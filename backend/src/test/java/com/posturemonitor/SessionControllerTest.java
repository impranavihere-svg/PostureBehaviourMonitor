package com.posturemonitor;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.posturemonitor.dto.SessionRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.hamcrest.Matchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
public class SessionControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    @DisplayName("GET /api/health returns status ok")
    void testHealthEndpoint() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"))
                .andExpect(jsonPath("$.service").value("Posture Behaviour Monitor API"));
    }

    @Test
    @DisplayName("POST /api/sessions persists session and events, GET /api/sessions retrieves them")
    void testCreateAndRetrieveSession() throws Exception {
        SessionRequest.EventRequest event = new SessionRequest.EventRequest(
                "Head / Neck Angle",
                "Sustained Deviation",
                14.2,
                12,
                5.0,
                "10:02:13 PM"
        );

        SessionRequest request = new SessionRequest(
                "2026-10-23T18:00:00Z",
                "2026-10-23T18:10:00Z",
                600,
                2,
                1,
                12.5,
                List.of(event)
        );

        String json = objectMapper.writeValueAsString(request);

        String response = mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").isNumber())
                .andExpect(jsonPath("$.durationSeconds").value(600))
                .andExpect(jsonPath("$.totalAlerts").value(2))
                .andExpect(jsonPath("$.totalEvents").value(1))
                .andExpect(jsonPath("$.events", hasSize(1)))
                .andExpect(jsonPath("$.events[0].measurement").value("Head / Neck Angle"))
                .andReturn().getResponse().getContentAsString();

        Number id = com.jayway.jsonpath.JsonPath.read(response, "$.id");

        // Verify retrieval by ID
        mockMvc.perform(get("/api/sessions/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.events", hasSize(1)));

        // Verify insights endpoint works for this session
        mockMvc.perform(get("/api/sessions/" + id + "/insights"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sessionId").value(id))
                .andExpect(jsonPath("$.riskLevel").isNotEmpty())
                .andExpect(jsonPath("$.summary").isNotEmpty())
                .andExpect(jsonPath("$.provider").isNotEmpty());
    }

    @Test
    @DisplayName("POST /api/sessions with invalid timestamp returns 400 Bad Request")
    void testInvalidTimestampReturns400() throws Exception {
        String invalidJson = """
            {
                "startedAt": "not-a-date",
                "endedAt": "also-not-a-date",
                "durationSeconds": 100,
                "totalAlerts": 0,
                "totalEvents": 0,
                "longestSustainedSeconds": 0
            }
        """;

        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invalidJson))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("GET /api/sessions/999999 returns 404 Not Found")
    void testNonExistentSessionReturns404() throws Exception {
        mockMvc.perform(get("/api/sessions/999999"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("POST /api/sessions with endedAt earlier than startedAt returns 400 Bad Request")
    void testEndedAtBeforeStartedAtReturns400() throws Exception {
        String invalidOrderJson = """
            {
                "startedAt": "2026-10-23T18:10:00Z",
                "endedAt": "2026-10-23T18:00:00Z",
                "durationSeconds": 600,
                "totalAlerts": 0,
                "totalEvents": 0,
                "longestSustainedSeconds": 0
            }
        """;

        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invalidOrderJson))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("POST /api/sessions with invalid nested EventRequest returns 400 Validation Failed")
    void testInvalidNestedEventReturns400() throws Exception {
        String invalidEventJson = """
            {
                "startedAt": "2026-10-23T18:00:00Z",
                "endedAt": "2026-10-23T18:05:00Z",
                "durationSeconds": 300,
                "totalAlerts": 1,
                "totalEvents": 1,
                "longestSustainedSeconds": 10.0,
                "events": [
                    {
                        "measurement": "   ",
                        "type": "Sustained Deviation",
                        "peakDeviation": -5.0,
                        "durationSeconds": 10,
                        "baselineValue": 5.0,
                        "time": "10:02:13 PM"
                    }
                ]
            }
        """;

        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(invalidEventJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Validation failed"));
    }

    @Test
    @DisplayName("POST /api/sessions with negative metrics or peakDeviation > 180 returns 400")
    void testOutOfRangeNumericFieldsReturn400() throws Exception {
        String outOfRangeJson = """
            {
                "startedAt": "2026-10-23T18:00:00Z",
                "endedAt": "2026-10-23T18:05:00Z",
                "durationSeconds": -10,
                "totalAlerts": 0,
                "totalEvents": 0,
                "longestSustainedSeconds": 0,
                "events": [
                    {
                        "measurement": "Head / Neck Angle",
                        "type": "Sustained Deviation",
                        "peakDeviation": 250.0,
                        "durationSeconds": 5
                    }
                ]
            }
        """;

        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(outOfRangeJson))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Validation failed"));
    }

    @Test
    @DisplayName("POST /api/sessions with malformed JSON returns consistent 400 error payload")
    void testMalformedJsonReturns400() throws Exception {
        mockMvc.perform(post("/api/sessions")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{invalid-json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.error").value("Malformed request payload"));
    }
}
