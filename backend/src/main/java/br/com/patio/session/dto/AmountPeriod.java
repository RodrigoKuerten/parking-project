package br.com.patio.session.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record AmountPeriod(
        BigDecimal amount,
        LocalDateTime entryAt,
        LocalDateTime exitAt
) {
}
