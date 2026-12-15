package org.scholarcommons.validator;

/**
 * Represents a single spec compliance, security, or hygiene finding.
 */
public record ValidationIssue(Severity severity, String code, String target, String message) {

    public enum Severity {
        ERROR,
        WARNING,
        INFO
    }

    @Override
    public String toString() {
        return String.format("[%s] %-30s (%s) %s", severity, code, target, message);
    }
}

