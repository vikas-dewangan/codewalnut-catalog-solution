package com.codewalnut.catalog;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.*;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
@Service
public class CatalogService {
    private static final List<String> CATEGORIES = List.of("TOOLS", "OFFICE", "ELECTRONICS");
    private final MongoTemplate mongo;
    public CatalogService(MongoTemplate mongo) { this.mongo=mongo; }

    public SearchResponse search(String q, String category, int page, int size) {
        String nameKeyPrefix = normalizeQuery(q);
        String categoryFilter = normalizeCategory(category);
        validatePagination(page, size);

        Criteria criteria = Criteria.where("active").is(true);
        if (!nameKeyPrefix.isEmpty()) {
            criteria.and("nameKey").regex(Pattern.compile("^" + Pattern.quote(nameKeyPrefix)));
        }
        if (!categoryFilter.isEmpty()) {
            criteria.and("category").is(categoryFilter);
        }

        Query criteriaQuery = Query.query(criteria);
        long total = mongo.count(criteriaQuery, Product.class);

        Query pageQuery = criteriaQuery.with(Sort.by(
                        Sort.Order.asc("nameKey"), Sort.Order.asc("_id")))
                .skip((long) page * size).limit(size);
        List<Product> items = mongo.find(pageQuery, Product.class);

        long totalPages = total == 0 ? 0 : (long) Math.ceil((double) total / size);
        return new SearchResponse(
                items.stream().map(SearchResponse.ProductView::from).toList(),
                page, size, total, totalPages);
    }

    public void setVisibility(String id, boolean active) {
        if (mongo.findById(id, Product.class) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found: " + id);
        }
        mongo.updateFirst(Query.query(Criteria.where("_id").is(id)),
                Update.update("active", active), Product.class);
    }

    private static String normalizeQuery(String q) {
        if (q == null) {
            return "";
        }
        String trimmed = q.trim();
        if (trimmed.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "q must not exceed 80 characters after trim");
        }
        return trimmed.toLowerCase(Locale.ROOT);
    }

    private static String normalizeCategory(String category) {
        if (category == null) {
            return "";
        }
        String trimmed = category.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        if (!CATEGORIES.contains(trimmed)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown category: " + trimmed);
        }
        return trimmed;
    }

    private static void validatePagination(int page, int size) {
        if (page < 0 || page > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "page must be between 0 and 1000 inclusive");
        }
        if (size < 1 || size > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "size must be between 1 and 100 inclusive");
        }
    }
}
