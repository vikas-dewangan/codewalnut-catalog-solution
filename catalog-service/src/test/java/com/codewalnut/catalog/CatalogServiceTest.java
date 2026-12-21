package com.codewalnut.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mongodb.client.result.UpdateResult;
import java.util.List;
import org.bson.Document;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class CatalogServiceTest {

    @Mock
    private MongoTemplate mongo;

    private CatalogService service;

    @BeforeEach
    void setUp() {
        service = new CatalogService(mongo);
    }

    @Test
    void search_normalizesQueryAndCategory_appliesActiveSortAndPagination() {
        Product p1 = product("FIX-001", "Alpha Drill", "alpha drill", "TOOLS", 10000, true);
        Product p2 = product("FIX-002", "Alpha Drill", "alpha drill", "TOOLS", 12000, true);

        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(3L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of(p1, p2));

        SearchResponse res = service.search("  ALPHA  ", " TOOLS ", 0, 2);

        assertThat(res.page()).isEqualTo(0);
        assertThat(res.size()).isEqualTo(2);
        assertThat(res.total()).isEqualTo(3);
        assertThat(res.totalPages()).isEqualTo(2);
        assertThat(res.items()).extracting(SearchResponse.ProductView::id)
                .containsExactly("FIX-001", "FIX-002");

        ArgumentCaptor<Query> findCaptor = ArgumentCaptor.forClass(Query.class);
        verify(mongo).find(findCaptor.capture(), eq(Product.class));

        Query captured = findCaptor.getValue();
        Document queryDoc = captured.getQueryObject();
        assertThat(queryDoc.get("active")).isEqualTo(true);
        assertThat(queryDoc.get("category")).isEqualTo("TOOLS");
        assertThat(queryDoc.get("nameKey").toString()).contains("^\\Qalpha\\E");

        Document sortDoc = captured.getSortObject();
        assertThat(sortDoc.get("nameKey")).isEqualTo(1);
        assertThat(sortDoc.get("_id")).isEqualTo(1);
        assertThat(captured.getSkip()).isEqualTo(0L);
        assertThat(captured.getLimit()).isEqualTo(2);
    }

    @Test
    void search_blankQueryAndCategory_matchesAllActiveWithoutNameKeyOrCategoryFilter() {
        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(50006L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of());

        SearchResponse res = service.search("   ", "   ", 1, 20);

        assertThat(res.total()).isEqualTo(50006L);
        assertThat(res.totalPages()).isEqualTo(2501L);

        ArgumentCaptor<Query> findCaptor = ArgumentCaptor.forClass(Query.class);
        verify(mongo).find(findCaptor.capture(), eq(Product.class));

        Document queryDoc = findCaptor.getValue().getQueryObject();
        assertThat(queryDoc.get("active")).isEqualTo(true);
        assertThat(queryDoc.containsKey("nameKey")).isFalse();
        assertThat(queryDoc.containsKey("category")).isFalse();
        assertThat(findCaptor.getValue().getSkip()).isEqualTo(20L);
        assertThat(findCaptor.getValue().getLimit()).isEqualTo(20);
    }

    @Test
    void search_escapesRegexMetacharactersLiterally() {
        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(0L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of());

        service.search("A+B.*", "", 0, 20);

        ArgumentCaptor<Query> findCaptor = ArgumentCaptor.forClass(Query.class);
        verify(mongo).find(findCaptor.capture(), eq(Product.class));

        Object nameKeyFilter = findCaptor.getValue().getQueryObject().get("nameKey");
        assertThat(nameKeyFilter.toString()).isEqualTo("^\\Qa+b.*\\E");
    }

    @Test
    void search_noMatches_returnsZeroTotalAndZeroTotalPages() {
        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(0L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of());

        SearchResponse res = service.search("zzzz-nonexistent", "", 0, 20);

        assertThat(res.items()).isEmpty();
        assertThat(res.total()).isZero();
        assertThat(res.totalPages()).isZero();
    }

    @Test
    void search_outOfRangeValidPage_returnsEmptyItemsWithUnchangedTotal() {
        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(3L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of());

        SearchResponse res = service.search("alpha", "TOOLS", 2, 2);

        assertThat(res.items()).isEmpty();
        assertThat(res.total()).isEqualTo(3);
        assertThat(res.totalPages()).isEqualTo(2);
        assertThat(res.page()).isEqualTo(2);
    }

    @Test
    void search_queryLongerThan80CharsAfterTrim_throws400() {
        String tooLong = "a".repeat(81);
        assertBadRequest(() -> service.search(tooLong, "", 0, 20));
        verify(mongo, never()).count(any(), eq(Product.class));
    }

    @Test
    void search_queryExactly80CharsAfterTrim_isAllowed() {
        String exact80 = "  " + "a".repeat(80) + "  ";
        when(mongo.count(any(Query.class), eq(Product.class))).thenReturn(0L);
        when(mongo.find(any(Query.class), eq(Product.class))).thenReturn(List.of());

        SearchResponse res = service.search(exact80, "", 0, 20);
        assertThat(res.total()).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"TO", "tools", "INVALID", "HARDWARE"})
    void search_invalidOrWrongCaseCategory_throws400(String badCategory) {
        assertBadRequest(() -> service.search("", badCategory, 0, 20));
        verify(mongo, never()).count(any(), eq(Product.class));
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 1001})
    void search_invalidPage_throws400(int badPage) {
        assertBadRequest(() -> service.search("", "", badPage, 20));
        verify(mongo, never()).count(any(), eq(Product.class));
    }

    @ParameterizedTest
    @ValueSource(ints = {0, -5, 101})
    void search_invalidSize_throws400(int badSize) {
        assertBadRequest(() -> service.search("", "", 0, badSize));
        verify(mongo, never()).count(any(), eq(Product.class));
    }

    @Test
    void setVisibility_existingProduct_updatesActiveFlag() {
        Product existing = product("FIX-001", "Alpha Drill", "alpha drill", "TOOLS", 10000, true);
        when(mongo.findById("FIX-001", Product.class)).thenReturn(existing);
        when(mongo.updateFirst(any(Query.class), any(Update.class), eq(Product.class)))
                .thenReturn(UpdateResult.acknowledged(1, 1L, null));

        service.setVisibility("FIX-001", false);

        ArgumentCaptor<Query> queryCaptor = ArgumentCaptor.forClass(Query.class);
        ArgumentCaptor<Update> updateCaptor = ArgumentCaptor.forClass(Update.class);
        verify(mongo).updateFirst(queryCaptor.capture(), updateCaptor.capture(), eq(Product.class));

        assertThat(queryCaptor.getValue().getQueryObject().get("_id")).isEqualTo("FIX-001");
        Document setDoc = updateCaptor.getValue().getUpdateObject().get("$set", Document.class);
        assertThat(setDoc.get("active")).isEqualTo(false);
    }

    @Test
    void setVisibility_unknownProduct_throws404() {
        when(mongo.findById("UNKNOWN", Product.class)).thenReturn(null);

        assertThatThrownBy(() -> service.setVisibility("UNKNOWN", false))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.NOT_FOUND));

        verify(mongo, never()).updateFirst(any(), any(), eq(Product.class));
    }

    private static void assertBadRequest(Runnable action) {
        assertThatThrownBy(action::run)
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode())
                        .isEqualTo(HttpStatus.BAD_REQUEST));
    }

    private static Product product(
            String id, String name, String nameKey, String category, long priceCents, boolean active) {
        return new Product(id, name, nameKey, category, priceCents, active);
    }
}