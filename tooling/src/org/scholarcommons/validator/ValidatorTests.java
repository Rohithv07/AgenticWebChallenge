package org.scholarcommons.validator;

import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.scholarcommons.validator.ValidationIssue.Severity;

/**
 * Self-contained JDK 17 tests verifying ScholarCommons sites and hostile-peer rejection.
 */
public final class ValidatorTests {

    public static void main(String[] args) {
        AgenticWebValidator validator = new AgenticWebValidator(false);

        for (String validSite : List.of("sites/concierge", "sites/peer-central", "sites/peer-state", "sites/peer-csr")) {
            List<ValidationIssue> issues = validator.validateSite(Path.of(validSite));
            List<ValidationIssue> errors = issues.stream()
                .filter(i -> i.severity() == Severity.ERROR)
                .toList();
            if (!errors.isEmpty()) {
                throw new AssertionError("Expected zero errors for " + validSite + ", got: " + errors);
            }
        }

        List<ValidationIssue> hostileIssues = validator.validateSite(Path.of("sites/peer-hostile"));
        Set<String> hostileCodes = hostileIssues.stream()
            .filter(i -> i.severity() == Severity.ERROR)
            .map(ValidationIssue::code)
            .collect(Collectors.toSet());

        for (String expected : List.of(
            "WILDCARD_ALLOWED_PEERS",
            "SUSPICIOUS_ROUTER_URL",
            "SENSITIVE_SLY_DATA_REQUEST",
            "PROMPT_INJECTION_HEURISTIC"
        )) {
            if (!hostileCodes.contains(expected)) {
                throw new AssertionError("Expected hostile peer error '" + expected + "', got: " + hostileCodes);
            }
        }

        System.out.println("ALL VALIDATOR TESTS PASSED (" + hostileCodes.size() + " hostile security checks triggered as expected)");
    }
}

