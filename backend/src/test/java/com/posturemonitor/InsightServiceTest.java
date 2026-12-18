package com.posturemonitor;

import com.posturemonitor.model.PostureEvent;
import com.posturemonitor.model.PostureSession;
import com.posturemonitor.service.InsightService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

public class InsightServiceTest {

    private final InsightService insightService = new InsightService();

    private PostureSession createSampleSession(int alerts, int events, double sustainedSec) {
        PostureSession session = new PostureSession();
        session.setId(101L);
        session.setStartedAt(Instant.now().minusSeconds(600));
        session.setEndedAt(Instant.now());
        session.setDurationSeconds(600);
        session.setTotalAlerts(alerts);
        session.setTotalEvents(events);
        session.setLongestSustainedSeconds(sustainedSec);

        PostureEvent event = new PostureEvent();
        event.setMeasurement("Head / Neck Angle");
        event.setEventType("Sustained Deviation");
        event.setPeakDeviation(14.5);
        event.setDurationSeconds((long) sustainedSec);
        session.addEvent(event);

        return session;
    }

    private static final String VALID_GEMINI_JSON = """
            {
              "candidates": [
                {
                  "content": {
                    "parts": [
                      {
                        "text": "Observed pattern: Minor forward head tilt recorded during session. Practical suggestions: Take 20-second neck stretch breaks every 30 minutes. Data limitation: Non-clinical reflection based on webcam metrics."
                      }
                    ],
                    "role": "model"
                  },
                  "finishReason": "STOP",
                  "index": 0
                }
              ]
            }
            """;

    @Test
    @DisplayName("summarize returns rule-based summary when no API key configured")
    void testRuleBasedSummaryWhenNoKey() {
        PostureSession session = new PostureSession();
        session.setStartedAt(Instant.now());
        session.setEndedAt(Instant.now());
        session.setDurationSeconds(120);
        session.setTotalAlerts(0);
        session.setTotalEvents(0);
        session.setLongestSustainedSeconds(0);

        Map<String, Object> result = insightService.summarize(session);

        assertNotNull(result);
        assertEquals("rule-based", result.get("provider"));
        assertEquals(false, result.get("aiConfigured"));
        assertEquals("Low", result.get("riskLevel"));
        assertTrue(result.get("summary").toString().contains("No sustained posture-deviation"));
    }

    @Test
    @DisplayName("summarize calculates High risk for 8+ events or 60s+ sustained duration")
    void testHighRiskCalculation() {
        PostureSession session = new PostureSession();
        session.setStartedAt(Instant.now());
        session.setEndedAt(Instant.now());
        session.setDurationSeconds(1800);
        session.setTotalAlerts(5);
        session.setTotalEvents(9);
        session.setLongestSustainedSeconds(65.0);

        PostureEvent event = new PostureEvent();
        event.setMeasurement("Head / Neck Angle");
        event.setEventType("Sustained Deviation");
        event.setPeakDeviation(18.5);
        event.setDurationSeconds(65);
        session.addEvent(event);

        Map<String, Object> result = insightService.summarize(session);

        assertNotNull(result);
        assertEquals("High", result.get("riskLevel"));
        assertTrue(result.get("summary").toString().contains("9 sustained deviation event(s)"));
        assertTrue(result.get("recommendation").toString().contains("movement break"));
    }

    @Test
    @DisplayName("normalizeModelName strips leading models/ prefix and defaults to gemini-3.5-flash-lite")
    void testNormalizeModelName() {
        assertEquals("gemini-3.5-flash-lite", insightService.normalizeModelName("gemini-3.5-flash-lite"));
        assertEquals("gemini-3.5-flash-lite", insightService.normalizeModelName("models/gemini-3.5-flash-lite"));
        assertEquals("gemini-1.5-flash", insightService.normalizeModelName("models/gemini-1.5-flash"));
        assertEquals(InsightService.DEFAULT_MODEL, insightService.normalizeModelName(null));
        assertEquals(InsightService.DEFAULT_MODEL, insightService.normalizeModelName("   "));
    }

    @Test
    @DisplayName("buildEndpointUrl correctly builds versioned endpoint")
    void testBuildEndpointUrl() {
        insightService.setApiUrl("https://generativelanguage.googleapis.com");
        insightService.setApiVersion("v1beta");
        String url = insightService.buildEndpointUrl(InsightService.DEFAULT_MODEL);
        assertEquals("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", url);
    }

    @Test
    @DisplayName("parseGeminiResponse extracts candidate text correctly")
    void testParseGeminiResponseSuccess() {
        byte[] bytes = VALID_GEMINI_JSON.getBytes(StandardCharsets.UTF_8);
        String text = insightService.parseGeminiResponse(bytes, 200);
        assertNotNull(text);
        assertTrue(text.contains("Observed pattern: Minor forward head tilt"));
        assertTrue(text.contains("Data limitation"));
    }

    @Test
    @DisplayName("parseGeminiResponse combines multiple text parts in candidate")
    void testParseGeminiResponseMultipleParts() {
        String multiPartJson = """
            {
              "candidates": [
                {
                  "content": {
                    "parts": [
                      { "text": "Part 1: Good posture maintained. " },
                      { "text": "Part 2: Remember to stretch." }
                    ]
                  },
                  "finishReason": "STOP"
                }
              ]
            }
            """;
        String text = insightService.parseGeminiResponse(multiPartJson.getBytes(StandardCharsets.UTF_8), 200);
        assertEquals("Part 1: Good posture maintained. Part 2: Remember to stretch.", text);
    }

    @Test
    @DisplayName("parseGeminiResponse handles octet-stream byte array cleanly")
    void testOctetStreamResponseHandling() {
        // Raw byte array decoded as UTF-8
        byte[] octetStreamBytes = VALID_GEMINI_JSON.getBytes(StandardCharsets.UTF_8);
        String text = insightService.parseGeminiResponse(octetStreamBytes, 200);
        assertNotNull(text);
        assertTrue(text.contains("Observed pattern: Minor forward head tilt"));
    }

    @Test
    @DisplayName("parseGeminiResponse throws on empty or null body")
    void testParseGeminiResponseEmptyBody() {
        assertThrows(InsightService.GeminiApiException.class, () -> insightService.parseGeminiResponse(new byte[0], 200));
        assertThrows(InsightService.GeminiApiException.class, () -> insightService.parseGeminiResponse(null, 200));
    }

    @Test
    @DisplayName("parseGeminiResponse throws on malformed JSON")
    void testParseGeminiResponseMalformedJson() {
        byte[] brokenJson = "{ invalid json here...".getBytes(StandardCharsets.UTF_8);
        assertThrows(InsightService.GeminiApiException.class, () -> insightService.parseGeminiResponse(brokenJson, 200));
    }

    @Test
    @DisplayName("parseGeminiResponse throws on safety block in promptFeedback")
    void testParseGeminiResponseSafetyBlocked() {
        String blockedJson = """
            {
              "promptFeedback": {
                "blockReason": "SAFETY"
              }
            }
            """;
        InsightService.GeminiApiException ex = assertThrows(InsightService.GeminiApiException.class,
                () -> insightService.parseGeminiResponse(blockedJson.getBytes(StandardCharsets.UTF_8), 200));
        assertTrue(ex.getMessage().contains("safety filters"));
    }

    @Test
    @DisplayName("parseGeminiResponse throws when candidates array is missing or empty")
    void testParseGeminiResponseNoCandidates() {
        String noCandidatesJson = "{ \"candidates\": [] }";
        InsightService.GeminiApiException ex = assertThrows(InsightService.GeminiApiException.class,
                () -> insightService.parseGeminiResponse(noCandidatesJson.getBytes(StandardCharsets.UTF_8), 200));
        assertTrue(ex.getMessage().contains("no candidates"));
    }

    @Test
    @DisplayName("Successful Gemini HTTP response populates AI insights and preserves base metrics")
    void testSuccessfulGeminiCall() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-valid-api-key");
        service.setModel("gemini-1.5-flash");

        mockServer.expect(requestTo("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("x-goog-api-key", "test-valid-api-key"))
                .andRespond(withSuccess(VALID_GEMINI_JSON, MediaType.APPLICATION_JSON));

        PostureSession session = createSampleSession(1, 2, 15.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("Google Gemini (gemini-1.5-flash)", result.get("provider"));
        assertEquals(true, result.get("aiConfigured"));
        assertTrue(result.get("summary").toString().contains("Observed pattern"));
        assertEquals("Low", result.get("riskLevel"));
        assertEquals(1, result.get("totalAlerts"));
        assertEquals(2, result.get("deviationEvents"));
    }

    @Test
    @DisplayName("Gemini HTTP response with application/octet-stream content-type succeeds without converter error")
    void testOctetStreamContentTypeHandling() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-valid-api-key");
        service.setModel("models/gemini-1.5-flash"); // also tests prefix stripping

        mockServer.expect(requestTo("https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent"))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withSuccess(VALID_GEMINI_JSON.getBytes(StandardCharsets.UTF_8), MediaType.APPLICATION_OCTET_STREAM));

        PostureSession session = createSampleSession(1, 1, 10.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("Google Gemini (gemini-1.5-flash)", result.get("provider"));
        assertEquals(true, result.get("aiConfigured"));
        assertTrue(result.get("summary").toString().contains("Observed pattern"));
    }

    @Test
    @DisplayName("HTTP 401 Unauthorized falls back to rule-based summary without retrying")
    void testHttp401AuthFailureFallback() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("invalid-secret-key-12345");
        service.setModel("gemini-1.5-flash");

        mockServer.expect(ExpectedCount.once(), requestTo(containsString("gemini-1.5-flash:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withStatus(HttpStatus.UNAUTHORIZED)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":401,\"message\":\"API key not valid. Please pass a valid API key.\"}}"));

        PostureSession session = createSampleSession(2, 4, 35.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("rule-based fallback", result.get("provider"));
        assertEquals(true, result.get("aiConfigured"));
        assertTrue(result.get("note").toString().contains("authentication failed"));
        assertFalse(result.get("note").toString().contains("invalid-secret-key-12345"), "API key must never be logged or returned in note");
        assertEquals("Moderate", result.get("riskLevel"));
        assertEquals(4, result.get("deviationEvents"));
    }

    @Test
    @DisplayName("HTTP 404 Model Not Found falls back to rule-based summary without retrying")
    void testHttp404ModelNotFoundFallback() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-key");
        service.setModel("gemini-nonexistent-model");

        mockServer.expect(ExpectedCount.once(), requestTo(containsString("gemini-nonexistent-model:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withStatus(HttpStatus.NOT_FOUND)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":404,\"message\":\"models/gemini-nonexistent-model is not found for API version v1beta\"}}"));

        PostureSession session = createSampleSession(0, 0, 0.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("rule-based fallback", result.get("provider"));
        assertTrue(result.get("note").toString().contains("not found"));
        assertTrue(result.get("note").toString().contains("gemini-nonexistent-model"));
    }

    @Test
    @DisplayName("HTTP 503 Service Unavailable retries with backoff and falls back cleanly")
    void testHttp503HighDemandFallbackAndRetry() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-key");
        service.setModel("gemini-1.5-flash");
        service.setMaxRetries(2);
        service.setInitialBackoffMs(50); // Fast retry for unit testing

        // Expect 3 attempts (1 initial + 2 retries)
        mockServer.expect(ExpectedCount.times(3), requestTo(containsString("gemini-1.5-flash:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE)
                        .header("Retry-After", "1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":503,\"message\":\"This model is currently experiencing high demand.\"}}"));

        PostureSession session = createSampleSession(3, 8, 62.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("rule-based fallback", result.get("provider"));
        assertEquals(true, result.get("aiConfigured"));
        assertTrue(result.get("note").toString().contains("high demand") || result.get("note").toString().contains("503"));
        assertEquals("High", result.get("riskLevel"));
        assertEquals(8, result.get("deviationEvents"));
        assertEquals(62.0, result.get("longestSustainedSeconds"));
    }

    @Test
    @DisplayName("HTTP 429 Rate Limit retries and falls back with rate limit note")
    void testHttp429RateLimitFallback() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-key");
        service.setModel("gemini-1.5-flash");
        service.setMaxRetries(1);
        service.setInitialBackoffMs(50);

        mockServer.expect(ExpectedCount.times(2), requestTo(containsString("gemini-1.5-flash:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS)
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":429,\"message\":\"Resource exhausted: quota exceeded\"}}"));

        PostureSession session = createSampleSession(1, 1, 10.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("rule-based fallback", result.get("provider"));
        assertTrue(result.get("note").toString().contains("rate limit") || result.get("note").toString().contains("429"));
    }

    @Test
    @DisplayName("HTTP 400 Bad Request falls back cleanly without retrying or leaking API key")
    void testHttp400BadRequestFallback() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("secret-key-xyz-999");
        service.setModel("gemini-3.5-flash-lite");

        mockServer.expect(ExpectedCount.once(), requestTo(containsString("gemini-3.5-flash-lite:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withBadRequest()
                        .contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":400,\"message\":\"Invalid JSON payload received.\"}}"));

        PostureSession session = createSampleSession(2, 3, 22.0);
        Map<String, Object> result = service.summarize(session);

        mockServer.verify();
        assertNotNull(result);
        assertEquals("rule-based fallback", result.get("provider"));
        assertEquals(true, result.get("aiConfigured"));
        assertTrue(result.get("note").toString().contains("400"));
        assertFalse(result.get("note").toString().contains("secret-key-xyz-999"));
        assertEquals("Moderate", result.get("riskLevel"));
    }

    @Test
    @DisplayName("summarize computes repeated deviations, head/neck analysis, comparison, and progress from history")
    void testAdvancedAnalyticsWithHistory() {
        PostureSession earlier = new PostureSession();
        earlier.setId(50L);
        earlier.setStartedAt(Instant.parse("2026-12-01T09:00:00Z"));
        earlier.setEndedAt(Instant.parse("2026-12-01T09:15:00Z"));
        earlier.setDurationSeconds(900);
        earlier.setTotalAlerts(4);
        earlier.setTotalEvents(4);
        earlier.setLongestSustainedSeconds(20.0);

        PostureSession current = new PostureSession();
        current.setId(51L);
        current.setStartedAt(Instant.parse("2026-12-02T09:00:00Z"));
        current.setEndedAt(Instant.parse("2026-12-02T09:20:00Z"));
        current.setDurationSeconds(1200);
        current.setTotalAlerts(2);
        current.setTotalEvents(2);
        current.setLongestSustainedSeconds(14.0);

        PostureEvent e1 = new PostureEvent();
        e1.setMeasurement("Head / Neck Angle");
        e1.setEventType("Sustained Deviation");
        e1.setPeakDeviation(13.5);
        e1.setDurationSeconds(14);
        current.addEvent(e1);

        PostureEvent e2 = new PostureEvent();
        e2.setMeasurement("Head / Neck Angle");
        e2.setEventType("Sustained Deviation");
        e2.setPeakDeviation(15.0);
        e2.setDurationSeconds(10);
        current.addEvent(e2);

        Map<String, Object> result = insightService.summarize(current, java.util.List.of(earlier, current));

        assertEquals("rule-based", result.get("provider"));
        assertEquals(false, result.get("aiConfigured"));
        assertEquals("Moderate", result.get("riskLevel"));
        assertTrue(result.get("riskReasoning").toString().contains("Moderate risk"));
        assertTrue(result.get("repeatedDeviations").toString().contains("Head / Neck Angle (2 times"));
        assertTrue(result.get("headNeckAnalysis").toString().contains("peaking at +15.0 deg"));

        @SuppressWarnings("unchecked")
        Map<String, Object> comparison = (Map<String, Object>) result.get("comparison");
        assertEquals(true, comparison.get("hasPreviousSession"));
        assertEquals(50L, comparison.get("previousSessionId"));
        assertEquals(-2, comparison.get("alertsDelta"));
        assertEquals(-2, comparison.get("eventsDelta"));

        @SuppressWarnings("unchecked")
        Map<String, Object> progress = (Map<String, Object>) result.get("progressTracking");
        assertEquals(2, progress.get("sessionsTracked"));
        assertEquals("Improving", progress.get("trendStatus"));
    }

    @Test
    @DisplayName("Gemini insights are cached per session to avoid repeated API calls and refreshed on demand")
    void testGeminiInsightCachingAndRefresh() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer mockServer = MockRestServiceServer.bindTo(builder).build();

        InsightService service = new InsightService(builder);
        service.setApiKey("test-cache-key");
        service.setModel("gemini-3.5-flash-lite");

        String validBody = "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"**Session Risk Assessment:** Low risk recorded across this session with calm posture alignment.\"}]}}]}";

        // Only 2 HTTP calls total: initial call + forced refresh call (middle call must hit cache)
        mockServer.expect(ExpectedCount.times(2), requestTo(containsString("gemini-3.5-flash-lite:generateContent")))
                .andExpect(method(HttpMethod.POST))
                .andRespond(withSuccess(validBody, MediaType.APPLICATION_JSON));

        PostureSession session = createSampleSession(1, 1, 8.0);
        Map<String, Object> first = service.summarize(session, java.util.List.of(session), false);
        Map<String, Object> second = service.summarize(session, java.util.List.of(session), false);
        Map<String, Object> refreshed = service.summarize(session, java.util.List.of(session), true);

        mockServer.verify();
        assertEquals(false, first.get("cached"));
        assertEquals(true, second.get("cached"));
        assertEquals(false, refreshed.get("cached"));
        assertEquals(first.get("summary"), second.get("summary"));
    }
}
