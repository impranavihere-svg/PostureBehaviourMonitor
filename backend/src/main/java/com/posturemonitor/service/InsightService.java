package com.posturemonitor.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.posturemonitor.model.PostureEvent;
import com.posturemonitor.model.PostureSession;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

@Service
public class InsightService {
        private static final Logger log = LoggerFactory.getLogger(InsightService.class);
        public static final String DEFAULT_MODEL = "gemini-3.5-flash-lite";

        private RestClient restClient;
        private final ObjectMapper mapper = new ObjectMapper();

        @Value("${gemini.api-key:${GEMINI_API_KEY:}}")
        private String apiKey;

        @Value("${gemini.model:${GEMINI_MODEL:" + DEFAULT_MODEL + "}}")
        private String model = DEFAULT_MODEL;

        @Value("${gemini.api-url:${GEMINI_API_URL:https://generativelanguage.googleapis.com}}")
        private String apiUrl = "https://generativelanguage.googleapis.com";

        @Value("${gemini.api-version:${GEMINI_API_VERSION:v1beta}}")
        private String apiVersion = "v1beta";

        private int maxRetries = 2; // total attempts = 1 + 2 = 3
        private long initialBackoffMs = 500;

        private static final int MAX_CACHE_ENTRIES = 100;
        private static final Duration CACHE_TTL = Duration.ofMinutes(30);
        private final ConcurrentHashMap<String, CachedInsight> insightCache = new ConcurrentHashMap<>();

        public InsightService() {
                SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
                factory.setConnectTimeout(Duration.ofSeconds(5));
                factory.setReadTimeout(Duration.ofSeconds(15));
                this.restClient = RestClient.builder().requestFactory(factory).build();
        }

        public InsightService(RestClient.Builder builder) {
                this.restClient = builder.build();
        }

        public InsightService(RestClient restClient) {
                this.restClient = restClient;
        }

        // Setters for testability and programmatic configuration
        public void setRestClient(RestClient restClient) {
                this.restClient = restClient;
        }

        public void setApiKey(String apiKey) {
                this.apiKey = apiKey;
        }

        public void setModel(String model) {
                this.model = model;
        }

        public void setApiUrl(String apiUrl) {
                this.apiUrl = apiUrl;
        }

        public void setApiVersion(String apiVersion) {
                this.apiVersion = apiVersion;
        }

        public void setMaxRetries(int maxRetries) {
                this.maxRetries = maxRetries;
        }

        public void setInitialBackoffMs(long initialBackoffMs) {
                this.initialBackoffMs = initialBackoffMs;
        }

        public String getApiKey() {
                return apiKey;
        }

        public String getModel() {
                return model;
        }

        public Map<String, Object> summarize(PostureSession session) {
                return summarize(session, List.of(), false);
        }

        public Map<String, Object> summarize(PostureSession session, List<PostureSession> history) {
                return summarize(session, history, false);
        }

        public Map<String, Object> summarize(PostureSession session, List<PostureSession> history, boolean forceRefresh) {
                SessionAnalytics analytics = analyzeSessionAndHistory(session, history);
                Map<String, Object> out = baseSummary(session, analytics);
                if (apiKey == null || apiKey.isBlank()) {
                        out.put("provider", "rule-based");
                        out.put("aiConfigured", false);
                        out.put("cached", false);
                        out.put("note",
                                        "Add GEMINI_API_KEY to the backend environment to enable Generative AI. Rule-based insights are shown for now.");
                        return out;
                }

                String cleanModel = normalizeModelName(model);
                String cacheKey = buildCacheKey(session, history, cleanModel);

                if (!forceRefresh && cacheKey != null) {
                        CachedInsight cached = getCachedInsight(cacheKey);
                        if (cached != null) {
                                out.put("summary", cached.summary());
                                out.put("provider", cached.provider());
                                out.put("aiConfigured", true);
                                out.put("cached", true);
                                out.put("note",
                                                "Cached Gemini-generated reflection based strictly on recorded session metrics and saved history; not a medical assessment.");
                                return out;
                        }
                }

                try {
                        log.info("Requesting Gemini insights for session {} using model {}", session.getId(),
                                        cleanModel);
                        String text = callGeminiWithRetry(session, analytics, cleanModel);

                        if (!isValidGeneratedSummary(text)) {
                                log.warn("Gemini output failed quality/grounding validation for session {}. Falling back to rule-based summary.",
                                                session.getId());
                                out.put("provider", "rule-based fallback");
                                out.put("aiConfigured", true);
                                out.put("cached", false);
                                out.put("note", "Gemini returned an incomplete or unverified response. A rule-based summary is shown instead.");
                                return out;
                        }

                        String provider = "Google Gemini (" + cleanModel + ")";
                        if (cacheKey != null) {
                                putCachedInsight(cacheKey, text, provider);
                        }

                        out.put("summary", text);
                        out.put("provider", provider);
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note",
                                        "AI-generated reflection based strictly on recorded session metrics and saved history; not a medical assessment.");
                        log.info("Successfully generated Gemini insights for session {}", session.getId());
                } catch (GeminiAuthException ex) {
                        log.warn("Gemini authentication failed for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), maskApiKey(ex.getMessage()));
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Gemini authentication failed. Please verify your GEMINI_API_KEY. A rule-based summary is shown instead.");
                } catch (GeminiNotFoundException ex) {
                        log.warn("Gemini model not found for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), maskApiKey(ex.getMessage()));
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Configured Gemini model '" + cleanModel
                                        + "' was not found. A rule-based summary is shown instead.");
                } catch (GeminiRateLimitException ex) {
                        log.warn("Gemini rate limit exceeded for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), maskApiKey(ex.getMessage()));
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Gemini service rate limit reached (HTTP 429). A rule-based summary is shown instead.");
                } catch (GeminiServiceUnavailableException ex) {
                        log.warn("Gemini service unavailable for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), maskApiKey(ex.getMessage()));
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Gemini service is temporarily experiencing high demand (HTTP "
                                        + ex.getStatusCode() + "). A rule-based summary is shown instead.");
                } catch (GeminiBadRequestException ex) {
                        log.warn("Gemini request was rejected for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), maskApiKey(ex.getMessage()));
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Gemini request was rejected (HTTP 400). A rule-based summary is shown instead.");
                } catch (Exception ex) {
                        String safeMessage = maskApiKey(ex.getMessage());
                        log.warn("Gemini request failed for session {}: {}. Falling back to rule-based summary.",
                                        session.getId(), safeMessage);
                        out.put("provider", "rule-based fallback");
                        out.put("aiConfigured", true);
                        out.put("cached", false);
                        out.put("note", "Gemini could not generate insights right now (" + ex.getClass().getSimpleName()
                                        + "). A rule-based summary is shown instead.");
                }
                return out;
        }

        public void clearCache() {
                insightCache.clear();
        }

        private String buildCacheKey(PostureSession session, List<PostureSession> history, String cleanModel) {
                if (session == null || session.getId() == null) {
                        return null;
                }
                int historySize = history != null ? history.size() : 0;
                int eventCount = session.getEvents() != null ? session.getEvents().size() : session.getTotalEvents();
                return session.getId() + "|" + cleanModel + "|" + session.getDurationSeconds()
                                + "|" + session.getTotalAlerts() + "|" + eventCount + "|h" + historySize;
        }

        private CachedInsight getCachedInsight(String key) {
                CachedInsight entry = insightCache.get(key);
                if (entry == null) {
                        return null;
                }
                if (entry.expiresAt().isBefore(Instant.now())) {
                        insightCache.remove(key);
                        return null;
                }
                return entry;
        }

        private void putCachedInsight(String key, String summary, String provider) {
                if (insightCache.size() >= MAX_CACHE_ENTRIES) {
                        Instant now = Instant.now();
                        insightCache.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
                        if (insightCache.size() >= MAX_CACHE_ENTRIES) {
                                String oldestKey = insightCache.keySet().iterator().next();
                                insightCache.remove(oldestKey);
                        }
                }
                insightCache.put(key, new CachedInsight(summary, provider, Instant.now().plus(CACHE_TTL)));
        }

        private boolean isValidGeneratedSummary(String text) {
                if (text == null || text.trim().length() < 20) {
                        return false;
                }
                String lower = text.toLowerCase(Locale.ROOT);
                return !lower.contains("[insert") && !lower.contains("[tbd") && !lower.contains("<script");
        }

        private String callGeminiWithRetry(PostureSession session, SessionAnalytics analytics, String cleanModel) {
                String prompt = buildPrompt(session, analytics);
                Map<String, Object> request = Map.of(
                                "contents", new Object[] { Map.of("parts", new Object[] { Map.of("text", prompt) }) },
                                "generationConfig", Map.of("temperature", 0.3, "maxOutputTokens", 750));

                String url = buildEndpointUrl(cleanModel);

                int attempts = 0;
                int maxAttempts = 1 + Math.max(0, maxRetries);
                long currentBackoff = initialBackoffMs;

                while (true) {
                        attempts++;
                        try {
                                GeminiRawResponse rawResponse = executeHttpRequest(url, request);
                                int statusCode = rawResponse.statusCode();
                                byte[] bodyBytes = rawResponse.bodyBytes();
                                HttpHeaders headers = rawResponse.headers();

                                if (statusCode >= 200 && statusCode < 300) {
                                        return parseGeminiResponse(bodyBytes, statusCode);
                                }

                                // Parse provider error message safely from body if present
                                String providerError = extractProviderErrorMessage(bodyBytes, statusCode);

                                if (statusCode == 401 || statusCode == 403) {
                                        throw new GeminiAuthException(statusCode, providerError);
                                }
                                if (statusCode == 404) {
                                        throw new GeminiNotFoundException(statusCode, providerError);
                                }
                                if (statusCode == 400) {
                                        throw new GeminiBadRequestException(statusCode, providerError);
                                }

                                // Retriable statuses: 429, 500, 502, 503, 504
                                boolean isRetriable = statusCode == 429 || statusCode == 500 || statusCode == 502
                                                || statusCode == 503 || statusCode == 504;

                                if (isRetriable && attempts < maxAttempts) {
                                        long delayMs = calculateDelay(headers, currentBackoff);
                                        log.warn("Gemini returned HTTP {} ({}). Retrying attempt {}/{} in {} ms...",
                                                        statusCode, providerError, attempts, maxAttempts, delayMs);
                                        sleep(delayMs);
                                        currentBackoff = Math.min(currentBackoff * 2, 3000);
                                        continue;
                                }

                                if (statusCode == 429) {
                                        throw new GeminiRateLimitException(statusCode, providerError);
                                }
                                if (statusCode == 503 || statusCode == 500 || statusCode == 502 || statusCode == 504) {
                                        throw new GeminiServiceUnavailableException(statusCode, providerError);
                                }

                                throw new GeminiApiException(statusCode,
                                                "Gemini API error (HTTP " + statusCode + "): " + providerError);
                        } catch (GeminiAuthException | GeminiNotFoundException | GeminiBadRequestException
                                        | GeminiRateLimitException | GeminiServiceUnavailableException ex) {
                                throw ex;
                        } catch (Exception ex) {
                                // Network or connection errors
                                if (attempts < maxAttempts) {
                                        log.warn("Gemini connection error: {}. Retrying attempt {}/{} in {} ms...",
                                                        maskApiKey(ex.getMessage()), attempts, maxAttempts,
                                                        currentBackoff);
                                        sleep(currentBackoff);
                                        currentBackoff = Math.min(currentBackoff * 2, 3000);
                                        continue;
                                }
                                throw (ex instanceof GeminiApiException gae) ? gae
                                                : new GeminiApiException(500, ex.getMessage(), ex);
                        }
                }
        }

        private GeminiRawResponse executeHttpRequest(String url, Map<String, Object> requestBody) {
                return restClient.post()
                                .uri(url)
                                .header("x-goog-api-key", apiKey != null ? apiKey.trim() : "")
                                .contentType(MediaType.APPLICATION_JSON)
                                .accept(MediaType.APPLICATION_JSON, MediaType.APPLICATION_OCTET_STREAM, MediaType.ALL)
                                .body(requestBody)
                                .exchange((clientRequest, clientResponse) -> {
                                        int status = clientResponse.getStatusCode().value();
                                        HttpHeaders headers = clientResponse.getHeaders();
                                        byte[] bytes = clientResponse.getBody().readAllBytes();
                                        return new GeminiRawResponse(status, headers, bytes);
                                });
        }

        public String parseGeminiResponse(byte[] responseBytes, int statusCode) {
                if (responseBytes == null || responseBytes.length == 0) {
                        throw new GeminiApiException(statusCode, "The AI provider returned an empty response body.");
                }

                String jsonStr = new String(responseBytes, StandardCharsets.UTF_8).trim();
                if (jsonStr.isEmpty()) {
                        throw new GeminiApiException(statusCode, "The AI provider returned an empty response.");
                }

                JsonNode root;
                try {
                        root = mapper.readTree(jsonStr);
                } catch (JsonProcessingException e) {
                        throw new GeminiApiException(statusCode,
                                        "Malformed JSON received from AI provider: " + e.getMessage(), e);
                }

                if (root.has("error")) {
                        JsonNode errorNode = root.path("error");
                        String msg = errorNode.path("message").asText("Unknown provider error");
                        int code = errorNode.path("code").asInt(statusCode);
                        throw new GeminiApiException(code, msg);
                }

                JsonNode promptFeedback = root.path("promptFeedback");
                if (promptFeedback.has("blockReason") && !promptFeedback.path("blockReason").asText().isBlank()) {
                        String reason = promptFeedback.path("blockReason").asText();
                        throw new GeminiApiException(statusCode,
                                        "AI request was blocked by safety filters (blockReason: " + reason + ")");
                }

                JsonNode candidates = root.path("candidates");
                if (!candidates.isArray() || candidates.isEmpty()) {
                        throw new GeminiApiException(statusCode, "The AI provider returned no candidates in response.");
                }

                JsonNode firstCandidate = candidates.get(0);
                String finishReason = firstCandidate.path("finishReason").asText("");
                JsonNode parts = firstCandidate.path("content").path("parts");

                StringBuilder textBuilder = new StringBuilder();
                if (parts.isArray()) {
                        for (JsonNode part : parts) {
                                String partText = part.path("text").asText("");
                                if (!partText.isBlank()) {
                                        textBuilder.append(partText);
                                }
                        }
                }

                String text = textBuilder.toString().trim();
                if (text.isEmpty()) {
                        if (!finishReason.isBlank() && !"STOP".equalsIgnoreCase(finishReason)) {
                                throw new GeminiApiException(statusCode,
                                                "The AI provider returned empty text (finishReason: " + finishReason
                                                                + ").");
                        }
                        throw new GeminiApiException(statusCode, "The AI provider returned an empty response.");
                }

                return text;
        }

        private String extractProviderErrorMessage(byte[] bodyBytes, int statusCode) {
                if (bodyBytes == null || bodyBytes.length == 0) {
                        return "HTTP " + statusCode;
                }
                try {
                        String json = new String(bodyBytes, StandardCharsets.UTF_8).trim();
                        JsonNode root = mapper.readTree(json);
                        if (root.has("error") && root.path("error").has("message")) {
                                return root.path("error").path("message").asText();
                        }
                        return json.length() > 200 ? json.substring(0, 200) + "..." : json;
                } catch (Exception ignored) {
                        return "HTTP " + statusCode;
                }
        }

        public String normalizeModelName(String rawModel) {
                if (rawModel == null || rawModel.isBlank()) {
                        return DEFAULT_MODEL;
                }
                String trimmed = rawModel.trim();
                if (trimmed.startsWith("models/")) {
                        return trimmed.substring("models/".length()).trim();
                }
                return trimmed;
        }

        public String buildEndpointUrl(String cleanModel) {
                String base = apiUrl != null && !apiUrl.isBlank() ? apiUrl.trim()
                                : "https://generativelanguage.googleapis.com";
                if (base.endsWith("/"))
                        base = base.substring(0, base.length() - 1);
                String ver = apiVersion != null && !apiVersion.isBlank() ? apiVersion.trim() : "v1beta";
                ver = ver.replaceFirst("^/+", "").replaceFirst("/+$", "");
                return base + "/" + ver + "/models/" + cleanModel + ":generateContent";
        }

        private long calculateDelay(HttpHeaders headers, long defaultBackoff) {
                if (headers != null && headers.containsKey("Retry-After")) {
                        String retryAfter = headers.getFirst("Retry-After");
                        if (retryAfter != null && !retryAfter.isBlank()) {
                                try {
                                        long seconds = Long.parseLong(retryAfter.trim());
                                        // Clamp to maximum 3000ms so we do not delay UI excessively
                                        return Math.min(Math.max(seconds * 1000L, 500L), 3000L);
                                } catch (NumberFormatException ignored) {
                                }
                        }
                }
                return defaultBackoff;
        }

        private void sleep(long ms) {
                try {
                        Thread.sleep(ms);
                } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                }
        }

        private String maskApiKey(String text) {
                if (text == null)
                        return "Unknown error";
                if (apiKey != null && !apiKey.isBlank()) {
                        return text.replace(apiKey.trim(), "[REDACTED]");
                }
                return text;
        }

        public Map<String, Object> baseSummary(PostureSession s) {
                return baseSummary(s, analyzeSessionAndHistory(s, List.of()));
        }

        public Map<String, Object> baseSummary(PostureSession s, SessionAnalytics analytics) {
                Map<String, Object> out = new LinkedHashMap<>();
                String risk = analytics.riskLevel();
                out.put("sessionId", s.getId());
                out.put("riskLevel", risk);
                out.put("riskReasoning", analytics.riskReasoning());
                out.put("durationMinutes", Math.round(s.getDurationSeconds() / 6.0) / 10.0);
                out.put("totalAlerts", s.getTotalAlerts());
                out.put("deviationEvents", s.getTotalEvents());
                out.put("longestSustainedSeconds", s.getLongestSustainedSeconds());
                out.put("repeatedDeviations", analytics.repeatedDeviationsText());
                out.put("headNeckAnalysis", analytics.headNeckAnalysis());
                out.put("measurementBreakdown", analytics.measurementBreakdown());
                out.put("comparison", analytics.comparison());
                out.put("progressTracking", analytics.progressTracking());
                out.put("summary", buildRuleBasedSummary(s, analytics));
                out.put("recommendation", buildRuleBasedRecommendation(s, analytics));
                out.put("method", "Session-pattern summary; not a medical assessment.");
                return out;
        }

        public String buildPrompt(PostureSession s) {
                return buildPrompt(s, analyzeSessionAndHistory(s, List.of()));
        }

        public String buildPrompt(PostureSession s, SessionAnalytics analytics) {
                StringBuilder events = new StringBuilder();
                if (s.getEvents() != null) {
                        for (PostureEvent e : s.getEvents()) {
                                events.append("- measurement=").append(e.getMeasurement())
                                                .append(", type=").append(e.getEventType())
                                                .append(", peakDeviationDegrees=").append(e.getPeakDeviation())
                                                .append(", durationSeconds=").append(e.getDurationSeconds())
                                                .append("\n");
                        }
                }
                if (events.length() == 0)
                        events.append("No sustained deviation events recorded.\n");
                return "You are generating an educational posture analytics summary from real workstation sensor metrics. "
                                + "Use ONLY the exact metrics and historical comparison facts provided below. Never invent angles, percentages, or claims. Do not diagnose or claim medical certainty. "
                                + "Write 5 short bold sections using **Heading:** format (under 240 words total): "
                                + "**Session Risk Assessment**, **Repeated Deviations & Head/Neck Pattern**, **Comparison & Progress Over Time**, **Personalized Recommendations**, **Data Limitation**. "
                                + "\nComputed Risk: " + analytics.riskLevel() + " (" + analytics.riskReasoning() + ")"
                                + "\nDuration seconds: " + s.getDurationSeconds()
                                + "; total alerts: " + s.getTotalAlerts()
                                + "; deviation events: " + s.getTotalEvents()
                                + "; longest sustained deviation seconds: " + s.getLongestSustainedSeconds()
                                + "\nRepeated deviation summary: " + analytics.repeatedDeviationsText()
                                + "\nHead/Neck angle pattern: " + analytics.headNeckAnalysis()
                                + "\nComparison with previous session: " + analytics.comparison().get("summaryText")
                                + "\nProgress over time: " + analytics.progressTracking().get("summaryText")
                                + "\nRecorded events:\n" + events;
        }

        private SessionAnalytics analyzeSessionAndHistory(PostureSession s, List<PostureSession> history) {
                String risk = s.getTotalEvents() >= 8 || s.getLongestSustainedSeconds() >= 60 ? "High"
                                : s.getTotalEvents() >= 3 || s.getTotalAlerts() >= 2 ? "Moderate" : "Low";

                String riskReasoning;
                if ("High".equals(risk)) {
                        riskReasoning = String.format(
                                        "High risk triggered by %d sustained deviation event(s) and %.1fs longest continuous hold (threshold: >=8 events or >=60s sustained).",
                                        s.getTotalEvents(), s.getLongestSustainedSeconds());
                } else if ("Moderate".equals(risk)) {
                        riskReasoning = String.format(
                                        "Moderate risk triggered by %d sustained event(s) and %d audio alert(s) (threshold: 3-7 events or >=2 alerts).",
                                        s.getTotalEvents(), s.getTotalAlerts());
                } else if (s.getDurationSeconds() < 15 && s.getTotalEvents() == 0) {
                        riskReasoning = String.format(
                                        "Low risk over a brief %ds session with 0 sustained events; longer monitoring yields stronger behavioral baselines.",
                                        s.getDurationSeconds());
                } else {
                        riskReasoning = String.format(
                                        "Low risk with %d sustained event(s) and %d alert(s) across %.1f minutes of monitoring.",
                                        s.getTotalEvents(), s.getTotalAlerts(), s.getDurationSeconds() / 60.0);
                }

                // Aggregate events per measurement accurately
                Map<String, List<PostureEvent>> byMetric = new LinkedHashMap<>();
                if (s.getEvents() != null) {
                        for (PostureEvent e : s.getEvents()) {
                                String m = (e.getMeasurement() == null || e.getMeasurement().isBlank())
                                                ? "Unspecified Metric" : e.getMeasurement().trim();
                                byMetric.computeIfAbsent(m, k -> new ArrayList<>()).add(e);
                        }
                }

                List<Map<String, Object>> breakdown = new ArrayList<>();
                List<String> repeatedParts = new ArrayList<>();
                String primaryMetric = null;
                int maxMetricCount = 0;

                for (Map.Entry<String, List<PostureEvent>> entry : byMetric.entrySet()) {
                        String metric = entry.getKey();
                        List<PostureEvent> list = entry.getValue();
                        int count = list.size();
                        double maxPeak = list.stream().mapToDouble(PostureEvent::getPeakDeviation).max().orElse(0.0);
                        long totalSec = list.stream().mapToLong(PostureEvent::getDurationSeconds).sum();

                        Map<String, Object> item = new LinkedHashMap<>();
                        item.put("measurement", metric);
                        item.put("count", count);
                        item.put("maxPeakDeviation", Math.round(maxPeak * 10.0) / 10.0);
                        item.put("totalDurationSeconds", totalSec);
                        breakdown.add(item);

                        if (count > maxMetricCount) {
                                maxMetricCount = count;
                                primaryMetric = metric;
                        }
                        if (count >= 2) {
                                repeatedParts.add(String.format("%s (%d times, peak +%.1f deg, %ds total)",
                                                metric, count, maxPeak, totalSec));
                        }
                }

                String repeatedText;
                if (byMetric.isEmpty()) {
                        repeatedText = "No sustained posture-deviation events were recorded in this session.";
                } else if (!repeatedParts.isEmpty()) {
                        repeatedText = "Repeated deviations detected in: " + String.join("; ", repeatedParts) + ".";
                } else {
                        repeatedText = String.format(
                                        "Single isolated deviation recorded (%s, %d total event(s)); no repeated pattern yet.",
                                        primaryMetric, s.getTotalEvents());
                }

                // Dedicated Head / Neck Angle analysis
                List<PostureEvent> headNeckEvents = new ArrayList<>();
                for (Map.Entry<String, List<PostureEvent>> entry : byMetric.entrySet()) {
                        if (entry.getKey().toLowerCase().contains("head") || entry.getKey().toLowerCase().contains("neck")) {
                                headNeckEvents.addAll(entry.getValue());
                        }
                }
                String headNeckAnalysis;
                if (headNeckEvents.isEmpty()) {
                        headNeckAnalysis = "No sustained Head / Neck Angle deviations were recorded; lateral neck alignment remained within ±10.0 deg of your personal baseline (or insufficient event data).";
                } else {
                        double maxNeck = headNeckEvents.stream().mapToDouble(PostureEvent::getPeakDeviation).max().orElse(0.0);
                        double avgNeck = headNeckEvents.stream().mapToDouble(PostureEvent::getPeakDeviation).average().orElse(0.0);
                        long neckSecs = headNeckEvents.stream().mapToLong(PostureEvent::getDurationSeconds).sum();
                        headNeckAnalysis = String.format(
                                        "Head / Neck Angle deviated %d time(s), peaking at +%.1f deg (average peak +%.1f deg) across %ds total sustained duration.",
                                        headNeckEvents.size(), maxNeck, avgNeck, neckSecs);
                }

                // Previous session comparison & progress over time from real saved history
                List<PostureSession> ordered = new ArrayList<>();
                if (history != null) {
                        for (PostureSession h : history) {
                                if (h != null) ordered.add(h);
                        }
                }
                ordered.sort(Comparator.comparing(PostureSession::getStartedAt, Comparator.nullsLast(Comparator.naturalOrder()))
                                .thenComparing(PostureSession::getId, Comparator.nullsLast(Comparator.naturalOrder())));

                PostureSession prev = null;
                List<PostureSession> priorSessions = new ArrayList<>();
                for (PostureSession candidate : ordered) {
                        boolean isSame = s.getId() != null && candidate.getId() != null
                                        ? s.getId().equals(candidate.getId())
                                        : candidate == s;
                        if (isSame) {
                                break;
                        }
                        if (s.getStartedAt() != null && candidate.getStartedAt() != null
                                        && candidate.getStartedAt().isAfter(s.getStartedAt())) {
                                continue;
                        }
                        prev = candidate;
                        priorSessions.add(candidate);
                }

                Map<String, Object> comparison = new LinkedHashMap<>();
                if (prev == null) {
                        comparison.put("hasPreviousSession", false);
                        comparison.put("summaryText",
                                        "No earlier saved session exists in the database for side-by-side comparison.");
                } else {
                        int alertsDelta = s.getTotalAlerts() - prev.getTotalAlerts();
                        int eventsDelta = s.getTotalEvents() - prev.getTotalEvents();
                        double longestDelta = Math.round((s.getLongestSustainedSeconds() - prev.getLongestSustainedSeconds()) * 10.0) / 10.0;
                        long durationDelta = s.getDurationSeconds() - prev.getDurationSeconds();
                        String trendWord = alertsDelta < 0 || eventsDelta < 0 ? "fewer posture warnings than"
                                        : (alertsDelta > 0 || eventsDelta > 0 ? "more posture warnings than" : "the same warning count as");
                        comparison.put("hasPreviousSession", true);
                        comparison.put("previousSessionId", prev.getId());
                        comparison.put("alertsDelta", alertsDelta);
                        comparison.put("eventsDelta", eventsDelta);
                        comparison.put("longestSustainedDelta", longestDelta);
                        comparison.put("durationDeltaSeconds", durationDelta);
                        comparison.put("summaryText", String.format(
                                        "Compared to Session #%s (%d alerts, %d events), this session recorded %s the prior session (%+d alerts, %+d events, %+.1fs longest hold).",
                                        prev.getId() != null ? prev.getId() : "prior", prev.getTotalAlerts(), prev.getTotalEvents(),
                                        trendWord, alertsDelta, eventsDelta, longestDelta));
                }

                Map<String, Object> progress = new LinkedHashMap<>();
                int totalTracked = priorSessions.size() + 1;
                if (priorSessions.isEmpty()) {
                        progress.put("sessionsTracked", totalTracked);
                        progress.put("trendStatus", "Insufficient data");
                        progress.put("summaryText",
                                        "Only 1 saved session is available so far. Complete additional monitoring sessions to establish progress over time.");
                } else {
                        double priorAvgAlerts = priorSessions.stream().mapToInt(PostureSession::getTotalAlerts).average().orElse(0.0);
                        double priorAvgEvents = priorSessions.stream().mapToInt(PostureSession::getTotalEvents).average().orElse(0.0);
                        long cleanCount = priorSessions.stream().filter(ps -> ps.getTotalEvents() == 0).count()
                                        + (s.getTotalEvents() == 0 ? 1 : 0);
                        String status = s.getTotalAlerts() < priorAvgAlerts && s.getTotalEvents() <= priorAvgEvents ? "Improving"
                                        : (s.getTotalAlerts() > priorAvgAlerts || s.getTotalEvents() > priorAvgEvents ? "Needs Attention" : "Stable");
                        progress.put("sessionsTracked", totalTracked);
                        progress.put("cleanSessions", cleanCount);
                        progress.put("priorAverageAlerts", Math.round(priorAvgAlerts * 10.0) / 10.0);
                        progress.put("trendStatus", status);
                        progress.put("summaryText", String.format(
                                        "Across %d saved sessions (%d deviation-free), prior sessions averaged %.1f alerts and %.1f events vs %d alerts and %d events in this session (Status: %s).",
                                        totalTracked, cleanCount, priorAvgAlerts, priorAvgEvents, s.getTotalAlerts(), s.getTotalEvents(), status));
                }

                return new SessionAnalytics(risk, riskReasoning, repeatedText, headNeckAnalysis, primaryMetric, breakdown, comparison, progress);
        }

        private String buildRuleBasedSummary(PostureSession s, SessionAnalytics analytics) {
                if (s.getTotalEvents() == 0) {
                        return "**Session Risk Assessment:** " + analytics.riskLevel() + " — " + analytics.riskReasoning()
                                        + "\n\n**Repeated Deviations & Head/Neck Pattern:** " + analytics.repeatedDeviationsText() + " " + analytics.headNeckAnalysis()
                                        + "\n\n**Comparison & Progress Over Time:** " + analytics.comparison().get("summaryText") + " " + analytics.progressTracking().get("summaryText");
                }
                return "**Session Risk Assessment:** " + analytics.riskLevel() + " — " + analytics.riskReasoning()
                                + "\n\n**Repeated Deviations & Head/Neck Pattern:** " + analytics.repeatedDeviationsText() + " " + analytics.headNeckAnalysis()
                                + "\n\n**Comparison & Progress Over Time:** " + analytics.comparison().get("summaryText") + " " + analytics.progressTracking().get("summaryText");
        }

        private String buildRuleBasedRecommendation(PostureSession s, SessionAnalytics analytics) {
                if ("High".equals(analytics.riskLevel())) {
                        String focus = analytics.primaryMetric() != null ? " Focus on correcting " + analytics.primaryMetric() + "." : "";
                        return "Take a short movement break, raise your display closer to eye level, and review repeated events." + focus;
                }
                if ("Moderate".equals(analytics.riskLevel())) {
                        return "Check your sitting alignment, ensure shoulders remain relaxed, and follow the 30-minute break reminder.";
                }
                return "Continue monitoring with your calibrated baseline and keep your workstation ergonomics comfortable.";
        }

        public record SessionAnalytics(
                        String riskLevel,
                        String riskReasoning,
                        String repeatedDeviationsText,
                        String headNeckAnalysis,
                        String primaryMetric,
                        List<Map<String, Object>> measurementBreakdown,
                        Map<String, Object> comparison,
                        Map<String, Object> progressTracking) {
        }

        private record CachedInsight(String summary, String provider, Instant expiresAt) {
        }

        // Helper records and exception types
        public record GeminiRawResponse(int statusCode, HttpHeaders headers, byte[] bodyBytes) {
        }

        public static class GeminiApiException extends RuntimeException {
                private final int statusCode;

                public GeminiApiException(int statusCode, String message) {
                        super(message);
                        this.statusCode = statusCode;
                }

                public GeminiApiException(int statusCode, String message, Throwable cause) {
                        super(message, cause);
                        this.statusCode = statusCode;
                }

                public int getStatusCode() {
                        return statusCode;
                }
        }

        public static class GeminiAuthException extends GeminiApiException {
                public GeminiAuthException(int statusCode, String message) {
                        super(statusCode, message);
                }
        }

        public static class GeminiNotFoundException extends GeminiApiException {
                public GeminiNotFoundException(int statusCode, String message) {
                        super(statusCode, message);
                }
        }

        public static class GeminiBadRequestException extends GeminiApiException {
                public GeminiBadRequestException(int statusCode, String message) {
                        super(statusCode, message);
                }
        }

        public static class GeminiRateLimitException extends GeminiApiException {
                public GeminiRateLimitException(int statusCode, String message) {
                        super(statusCode, message);
                }
        }

        public static class GeminiServiceUnavailableException extends GeminiApiException {
                public GeminiServiceUnavailableException(int statusCode, String message) {
                        super(statusCode, message);
                }
        }
}
