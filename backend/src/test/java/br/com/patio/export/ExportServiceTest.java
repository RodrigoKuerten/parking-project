package br.com.patio.export;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import br.com.patio.session.ParkingSessionService;
import br.com.patio.shared.BusinessRuleException;
import java.time.LocalDateTime;
import org.junit.jupiter.api.Test;

class ExportServiceTest {

    private final ParkingSessionService sessions = mock(ParkingSessionService.class);
    private final ExportService service = new ExportService(sessions);
    private final LocalDateTime from = LocalDateTime.of(2026, 1, 1, 0, 0);

    @Test
    void rejectsPeriodLongerThan366Days() {
        assertThrows(BusinessRuleException.class, () -> service.export(null, from, from.plusDays(367)));
        verifyNoInteractions(sessions);
    }

    @Test
    void normalizesPlateAndTreatsBlankAsNoFilter() {
        LocalDateTime to = from.plusDays(366);

        service.export("abc-1234", from, to);
        service.export("  ", from, to);

        verify(sessions).countSpotsInDay(from, to, "ABC1234");
        verify(sessions).countSpotsInDay(from, to, null);
    }
}
