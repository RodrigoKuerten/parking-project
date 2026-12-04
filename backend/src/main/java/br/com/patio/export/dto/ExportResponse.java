package br.com.patio.export.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

public record ExportResponse(
        LocalDate date,
        BigDecimal amount,
        long spotsPerDay,
        BigDecimal averageMinutes
) {
}
