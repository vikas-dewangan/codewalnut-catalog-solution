package com.codewalnut.auth;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
@RestController
@RequestMapping("/api/auth")
public class LoginController {
    private final UserRepository users;
    private final PasswordEncoder passwords;
    private final TokenService tokens;
    public LoginController(UserRepository users, PasswordEncoder passwords, TokenService tokens) {
        this.users=users; this.passwords=passwords; this.tokens=tokens;
    }
    public record LoginRequest(@NotBlank String username, @NotBlank String password) {}
    public record LoginResponse(String accessToken, String role) {}
    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        UserAccount account = users.findById(request.username())
                .filter(user -> passwords.matches(request.password(), user.passwordHash()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid username or password"));
        return new LoginResponse(tokens.issue(account), account.role());
    }
}
