package com.urlshortner.controller;

import com.urlshortner.dto.UrlShortnerHealthResponse;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

@RestController
@RequestMapping("/api/health")
public class HealthController {

    @GetMapping
    public ResponseEntity<UrlShortnerHealthResponse> checkHealth() {
        return ResponseEntity.ok(
                UrlShortnerHealthResponse.builder()
                        .status("UP")
                        .service("urlshortner")
                        .timestamp(Instant.now())
                        .build()
        );
    }
}
