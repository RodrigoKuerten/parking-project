package br.com.patio.export;

import br.com.patio.export.dto.ExportResponse;
import br.com.patio.session.ParkingSessionService;
import br.com.patio.session.dto.AmountPeriod;
import br.com.patio.shared.BusinessRuleException;
import br.com.patio.shared.LicensePlate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
public class ExportService {

    private static final int MAX_PERIOD_DAYS = 90;

    private final ParkingSessionService parkingSessionService;

    public ExportService(ParkingSessionService parkingSessionService) {
        this.parkingSessionService = parkingSessionService;
    }

    public List<ExportResponse> export (String licencePlate, LocalDateTime from, LocalDateTime to) {
        if(from == null || to == null) {
            throw new BusinessRuleException("Invalid initial or final date.");
        }

        if (from.isAfter(to)) {
            throw new BusinessRuleException("The start date cannot be after the end date.");
        }

        if (ChronoUnit.DAYS.between(from, to) > MAX_PERIOD_DAYS) {
            throw new BusinessRuleException("The period cannot be longer than " + MAX_PERIOD_DAYS + " days.");
        }

        String plateFilter = licencePlate == null || licencePlate.isBlank()
                ? null
                : LicensePlate.normalize(licencePlate);

        List<AmountPeriod> amountPeriodList = this.parkingSessionService.countSpotsInDay(from, to, plateFilter);

        Map<LocalDate, List<AmountPeriod>> periodsByDay = new HashMap<>();

        for (AmountPeriod spot : amountPeriodList) {
            LocalDate daySpot = spot.exitAt().toLocalDate();

            if (!periodsByDay.containsKey(daySpot)) {
                periodsByDay.put(daySpot, new ArrayList<>());
            }

            periodsByDay.get(daySpot).add(spot);
        }
        LocalDate lastDay = to.minusNanos(1).toLocalDate();

        List<ExportResponse> exportResponseList = new ArrayList<>();

        for (LocalDate day = from.toLocalDate(); !day.isAfter(lastDay); day = day.plusDays(1)) {
            exportResponseList.add(calculateDay(day, periodsByDay.getOrDefault(day, List.of())));
        }

        return exportResponseList;
    }

    private ExportResponse calculateDay(LocalDate day, List<AmountPeriod> periods) {
        BigDecimal amountTotal = BigDecimal.ZERO;
        BigDecimal totalMinutes = BigDecimal.ZERO;
        int spotsValid = 0;

        for (AmountPeriod spot : periods) {
            if (spot.amount() == null || spot.amount().signum() < 0) {
                continue;
            }

            if (spot.entryAt() == null || spot.exitAt() == null) {
                continue;
            }

            long minutes = ChronoUnit.MINUTES.between(spot.entryAt(), spot.exitAt());

            if (minutes < 0) {
                continue;
            }

            amountTotal = amountTotal.add(spot.amount());
            totalMinutes = totalMinutes.add(BigDecimal.valueOf(minutes));
            spotsValid++;
        }

        BigDecimal averageMinutes = spotsValid > 0
                ? totalMinutes.divide(BigDecimal.valueOf(spotsValid), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;

        return new ExportResponse(day, amountTotal, spotsValid, averageMinutes);
    }
}