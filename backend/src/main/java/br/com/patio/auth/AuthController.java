package br.com.patio.auth;

import br.com.patio.auth.dto.ChangePasswordRequest;
import br.com.patio.auth.dto.LoginRequest;
import br.com.patio.auth.dto.LoginResponse;
import br.com.patio.security.AuthenticatedUser;
import br.com.patio.user.dto.UserResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService service;

    public AuthController(AuthService service) {
        this.service = service;
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest request) {
        return this.service.login(request);
    }

    @GetMapping("/me")
    public UserResponse me(Authentication authentication) {
        return this.service.me(AuthenticatedUser.email(authentication));
    }

    @PostMapping("/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody ChangePasswordRequest request, Authentication authentication) {
        this.service.changePassword(AuthenticatedUser.email(authentication), request);
    }
}
