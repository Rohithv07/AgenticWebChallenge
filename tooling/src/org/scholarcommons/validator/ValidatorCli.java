package org.scholarcommons.validator;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.scholarcommons.validator.ValidationIssue.Severity;

/**
 * CLI entrypoint for the ScholarCommons Open Agentic Web Spec & Security Validator.
 *
 * Usage:
 *   java -cp tooling/out org.scholarcommons.validator.ValidatorCli --site sites/concierge
 *   java -cp tooling/out org.scholarcommons.validator.ValidatorCli --all-sites sites --strict
 *   java -cp tooling/out org.scholarcommons.validator.ValidatorCli --remote https://example.pages.dev
 */
public final class ValidatorCli {

    public static void main(String[] args) throws IOException {
        boolean strict = false;
        boolean stampIntegrity = false;
        Path singleSite = null;
        Path allSitesDir = null;
        List<String> remoteUrls = new ArrayList<>();
        boolean expectFailure = false;

        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--strict" -> strict = true;
                case "--stamp-integrity" -> stampIntegrity = true;
                case "--expect-fail" -> expectFailure = true;
                case "--site" -> {
                    if (i + 1 >= args.length) usageAndExit();
                    singleSite = Path.of(args[++i]);
                }
                case "--all-sites" -> {
                    if (i + 1 >= args.length) usageAndExit();
                    allSitesDir = Path.of(args[++i]);
                }
                case "--remote" -> {
                    if (i + 1 >= args.length) usageAndExit();
                    remoteUrls.add(args[++i]);
                }
                default -> usageAndExit();
            }
        }

        if (singleSite == null && allSitesDir == null && remoteUrls.isEmpty()) {
            usageAndExit();
        }

        AgenticWebValidator validator = new AgenticWebValidator(strict);
        List<ValidationIssue> allIssues = new ArrayList<>();

        if (singleSite != null) {
            if (stampIntegrity) {
                int count = validator.stampIntegrity(singleSite);
                System.out.println("Stamped SRI integrity on " + count + " network(s) in " + singleSite);
            }
            allIssues.addAll(validator.validateSite(singleSite));
        }
        if (allSitesDir != null) {
            final boolean doStamp = stampIntegrity;
            try (Stream<Path> dirs = Files.list(allSitesDir)) {
                dirs.filter(Files::isDirectory)
                    .sorted()
                    .forEach(dir -> {
                        if (doStamp) {
                            int count = validator.stampIntegrity(dir);
                            if (count > 0) {
                                System.out.println("Stamped SRI integrity on " + count + " network(s) in " + dir);
                            }
                        }
                        allIssues.addAll(validator.validateSite(dir));
                    });
            }
        }
        for (String url : remoteUrls) {
            allIssues.addAll(validator.checkRemoteOrigin(url));
        }

        long errors = allIssues.stream().filter(i -> i.severity() == Severity.ERROR).count();
        long warnings = allIssues.stream().filter(i -> i.severity() == Severity.WARNING).count();

        for (ValidationIssue issue : allIssues) {
            System.out.println(issue);
        }
        System.out.printf("%nSummary: %d error(s), %d warning(s), %d total finding(s)%n",
            errors, warnings, allIssues.size());

        boolean failed = errors > 0;
        if (expectFailure) {
            System.exit(failed ? 0 : 1);
        } else {
            System.exit(failed ? 1 : 0);
        }
    }

    private static void usageAndExit() {
        System.err.println("Usage: ValidatorCli [--site <dir>] [--all-sites <dir>] [--remote <url>] [--stamp-integrity] [--strict] [--expect-fail]");
        System.exit(2);
    }
}

