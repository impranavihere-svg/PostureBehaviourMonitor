package com.posturemonitor.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

public record SessionRequest(
    @NotBlank(message = "startedAt timestamp is required")
    @Size(max = 64, message = "startedAt must not exceed 64 characters")
    String startedAt,

    @NotBlank(message = "endedAt timestamp is required")
    @Size(max = 64, message = "endedAt must not exceed 64 characters")
    String endedAt,

    @Min(value = 0, message = "durationSeconds must be non-negative")
    long durationSeconds,

    @Min(value = 0, message = "totalAlerts must be non-negative")
    int totalAlerts,

    @Min(value = 0, message = "totalEvents must be non-negative")
    int totalEvents,

    @DecimalMin(value = "0.0", message = "longestSustainedSeconds must be non-negative")
    double longestSustainedSeconds,

    @Valid
    List<EventRequest> events
) {
  public record EventRequest(
      @NotBlank(message = "measurement is required")
      @Size(max = 100, message = "measurement must not exceed 100 characters")
      String measurement,

      @NotBlank(message = "type is required")
      @Size(max = 100, message = "type must not exceed 100 characters")
      String type,

      @DecimalMin(value = "0.0", message = "peakDeviation must be non-negative")
      @DecimalMax(value = "180.0", message = "peakDeviation must not exceed 180.0 degrees")
      double peakDeviation,

      @Min(value = 0, message = "durationSeconds must be non-negative")
      long durationSeconds,

      @DecimalMin(value = "0.0", message = "baselineValue must be non-negative")
      @DecimalMax(value = "180.0", message = "baselineValue must not exceed 180.0 degrees")
      Double baselineValue,

      @Size(max = 64, message = "time must not exceed 64 characters")
      String time
  ) {}
}
