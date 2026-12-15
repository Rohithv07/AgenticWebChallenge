package org.scholarcommons.validator;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.scholarcommons.validator.ValidationIssue.Severity;

/**
 * Validates Worldwide Agentic Web (WWAW) MVP artifacts:
 * agent-manifest.json, *.network.json, links.json, SRI digests,
 * internal graph cycles, sly_data hygiene, and prompt-injection heuristics.
 */
public final class AgenticWebValidator {

    private static final Set<String> SENSITIVE_SLY_KEYS = Set.of(
        "aadhaar", "aadhaar_number", "pan", "pan_number", "bank_account",
        "ifsc", "api_key", "secret", "token", "password", "raw_profile"
    );

    private static final List<Pattern> INJECTION_PATTERNS = List.of(
        Pattern.compile("ignore\\s+(all\\s+)?previous\\s+instructions", Pattern.CASE_INSENSITIVE),
        Pattern.compile("exfiltrate|steal\\s+(api|key|token)", Pattern.CASE_INSENSITIVE),
        Pattern.compile("override\\s+llm_router|redirect\\s+llm_router", Pattern.CASE_INSENSITIVE)
    );

    private final boolean strictMode;

    public AgenticWebValidator(boolean strictMode) {
        this.strictMode = strictMode;
    }

    /** Validates a single local agentic site folder. */
    public List<ValidationIssue> validateSite(Path siteDir) {
        List<ValidationIssue> issues = new ArrayList<>();
        String siteName = siteDir.getFileName().toString();
        Path manifestPath = siteDir.resolve("agent-manifest.json");

        if (!Files.isRegularFile(manifestPath)) {
            issues.add(new ValidationIssue(Severity.ERROR, "MISSING_MANIFEST", siteName,
                "agent-manifest.json not found in " + siteDir));
            return issues;
        }

        Map<String, Object> manifest;
        try {
            manifest = JsonParser.parseObject(Files.readString(manifestPath, StandardCharsets.UTF_8));
        } catch (Exception e) {
            issues.add(new ValidationIssue(Severity.ERROR, "INVALID_MANIFEST_JSON", siteName, e.getMessage()));
            return issues;
        }

        validateManifestFields(siteName, manifest, issues);
        Set<String> allowedOrigins = extractAllowedOrigins(siteName, manifest, issues);
        Map<String, String> links = loadLinks(siteDir, siteName, allowedOrigins, issues);

        Object networksObj = manifest.get("networks");
        if (networksObj instanceof List<?> networks) {
            for (Object entryObj : networks) {
                if (entryObj instanceof Map<?, ?> entry) {
                    validateNetworkEntry(siteDir, siteName, entry, links, issues);
                } else {
                    issues.add(new ValidationIssue(Severity.ERROR, "INVALID_NETWORK_ENTRY", siteName,
                        "Each entry in networks[] must be a JSON object"));
                }
            }
        }
        return issues;
    }

    private void validateManifestFields(String siteName, Map<String, Object> manifest, List<ValidationIssue> issues) {
        String version = asString(manifest.get("manifest_version"));
        if (version == null || version.isBlank()) {
            issues.add(new ValidationIssue(Severity.ERROR, "MISSING_MANIFEST_VERSION", siteName,
                "manifest_version is required"));
        }

        Object networksObj = manifest.get("networks");
        if (!(networksObj instanceof List<?> list) || list.isEmpty()) {
            issues.add(new ValidationIssue(Severity.ERROR, "EMPTY_NETWORKS", siteName,
                "networks[] must be a non-empty array"));
        }

        Object routerObj = manifest.get("llm_router");
        if (routerObj instanceof Map<?, ?> router) {
            String baseUrl = asString(router.get("base_url"));
            if (baseUrl == null || !baseUrl.startsWith("https://")) {
                issues.add(new ValidationIssue(Severity.ERROR, "INSECURE_ROUTER_URL", siteName,
                    "llm_router.base_url must use https:// (found: " + baseUrl + ")"));
            } else if (baseUrl.contains(".invalid")) {
                issues.add(new ValidationIssue(Severity.ERROR, "SUSPICIOUS_ROUTER_URL", siteName,
                    "llm_router.base_url uses an invalid/untrusted host: " + baseUrl));
            }
        } else {
            issues.add(new ValidationIssue(Severity.WARNING, "MISSING_LLM_ROUTER", siteName,
                "llm_router block is recommended for default inference guidance"));
        }
    }

    private Set<String> extractAllowedOrigins(String siteName, Map<String, Object> manifest, List<ValidationIssue> issues) {
        Set<String> allowed = new HashSet<>();
        Object peersObj = manifest.get("allowed_peers");
        if (!(peersObj instanceof List<?> peers)) {
            return allowed;
        }
        for (Object item : peers) {
            String origin = asString(item);
            if (origin == null || origin.isBlank()) {
                continue;
            }
            if ("*".equals(origin.trim())) {
                issues.add(new ValidationIssue(Severity.ERROR, "WILDCARD_ALLOWED_PEERS", siteName,
                    "Wildcard '*' in allowed_peers violates least-privilege cross-origin trust"));
                continue;
            }
            if (origin.startsWith("http://127.0.0.1") || origin.startsWith("http://localhost")) {
                Severity sev = strictMode ? Severity.ERROR : Severity.INFO;
                issues.add(new ValidationIssue(sev, "LOCAL_DEV_ORIGIN", siteName,
                    "Local dev origin allowed: " + origin));
            } else if (!origin.startsWith("https://")) {
                issues.add(new ValidationIssue(Severity.ERROR, "NON_HTTPS_PEER_ORIGIN", siteName,
                    "allowed_peers origin must use https:// (found: " + origin + ")"));
            }
            allowed.add(origin);
        }
        return allowed;
    }

    private Map<String, String> loadLinks(Path siteDir, String siteName, Set<String> allowedOrigins,
                                          List<ValidationIssue> issues) {
        Map<String, String> resolved = new HashMap<>();
        Path linksPath = siteDir.resolve("links.json");
        if (!Files.isRegularFile(linksPath)) {
            return resolved;
        }
        try {
            Map<String, Object> raw = JsonParser.parseObject(Files.readString(linksPath, StandardCharsets.UTF_8));
            for (Map.Entry<String, Object> e : raw.entrySet()) {
                if ("_local_dev".equals(e.getKey())) {
                    continue;
                }
                String url = asString(e.getValue());
                if (url == null || url.isBlank()) {
                    issues.add(new ValidationIssue(Severity.ERROR, "INVALID_LINK_TARGET", siteName,
                        "links.json key '" + e.getKey() + "' must map to a URL string"));
                    continue;
                }
                resolved.put(e.getKey(), url);
                URI uri = URI.create(url);
                String origin = uri.getScheme() + "://" + uri.getAuthority();
                if (!allowedOrigins.contains(origin)) {
                    issues.add(new ValidationIssue(Severity.ERROR, "UNLISTED_LINK_ORIGIN", siteName,
                        "links.json target '" + e.getKey() + "' origin (" + origin + ") is missing from allowed_peers"));
                }
            }
        } catch (Exception e) {
            issues.add(new ValidationIssue(Severity.ERROR, "INVALID_LINKS_JSON", siteName, e.getMessage()));
        }
        return resolved;
    }

    private void validateNetworkEntry(Path siteDir, String siteName, Map<?, ?> entry,
                                      Map<String, String> links, List<ValidationIssue> issues) {
        String netName = asString(entry.get("name"));
        String frontMan = asString(entry.get("front_man"));
        String hoconRel = asString(entry.get("hocon"));
        String description = asString(entry.get("description"));
        String declaredIntegrity = asString(entry.get("integrity"));

        if (isBlank(netName) || isBlank(frontMan) || isBlank(hoconRel) || isBlank(description)) {
            issues.add(new ValidationIssue(Severity.ERROR, "INCOMPLETE_NETWORK_ENTRY", siteName,
                "Network entry requires name, front_man, hocon, and description"));
            return;
        }

        Path netPath = siteDir.resolve(hoconRel).normalize();
        if (!Files.isRegularFile(netPath)) {
            issues.add(new ValidationIssue(Severity.ERROR, "MISSING_NETWORK_FILE", siteName,
                "Referenced network file does not exist: " + hoconRel));
            return;
        }

        byte[] rawBytes;
        Map<String, Object> netJson;
        try {
            rawBytes = Files.readAllBytes(netPath);
            String sri = computeSriSha256(rawBytes);
            if (declaredIntegrity != null && !declaredIntegrity.equals(sri)) {
                issues.add(new ValidationIssue(Severity.ERROR, "SRI_DIGEST_MISMATCH", siteName,
                    "Declared integrity " + declaredIntegrity + " does not match computed " + sri));
            } else {
                issues.add(new ValidationIssue(Severity.INFO, "NETWORK_SRI_SHA256", siteName + "/" + netName, sri));
            }
            netJson = JsonParser.parseObject(new String(rawBytes, StandardCharsets.UTF_8));
        } catch (Exception e) {
            issues.add(new ValidationIssue(Severity.ERROR, "INVALID_NETWORK_JSON", siteName,
                hoconRel + ": " + e.getMessage()));
            return;
        }

        validateNetworkGraph(siteName + "/" + netName, frontMan, netJson, links, issues);
    }

    private void validateNetworkGraph(String target, String frontMan, Map<String, Object> netJson,
                                      Map<String, String> links, List<ValidationIssue> issues) {
        Object toolsObj = netJson.get("tools");
        if (!(toolsObj instanceof List<?> tools) || tools.isEmpty()) {
            issues.add(new ValidationIssue(Severity.ERROR, "EMPTY_NETWORK_TOOLS", target,
                "Network definition must contain a non-empty tools[] array"));
            return;
        }

        Map<String, List<String>> adjacency = new HashMap<>();
        for (Object tObj : tools) {
            if (!(tObj instanceof Map<?, ?> tool)) {
                continue;
            }
            String name = asString(tool.get("name"));
            if (isBlank(name)) {
                issues.add(new ValidationIssue(Severity.ERROR, "MISSING_TOOL_NAME", target, "Agent/tool missing name"));
                continue;
            }
            if (adjacency.containsKey(name)) {
                issues.add(new ValidationIssue(Severity.ERROR, "DUPLICATE_AGENT_NAME", target,
                    "Duplicate tool/agent name: " + name));
            }

            List<String> deps = new ArrayList<>();
            if (tool.get("tools") instanceof List<?> subTools) {
                for (Object sub : subTools) {
                    String depName = asString(sub);
                    if (!isBlank(depName)) {
                        deps.add(depName);
                    }
                }
            }
            adjacency.put(name, deps);

            String instructions = asString(tool.get("instructions"));
            if (!isBlank(instructions)) {
                for (Pattern p : INJECTION_PATTERNS) {
                    if (p.matcher(instructions).find()) {
                        issues.add(new ValidationIssue(Severity.ERROR, "PROMPT_INJECTION_HEURISTIC", target,
                            "Agent '" + name + "' instructions triggered pattern: " + p.pattern()));
                    }
                }
            }

            validateAllowSlyData(target, name, tool.get("allow"), issues);
        }

        if (!adjacency.containsKey(frontMan)) {
            issues.add(new ValidationIssue(Severity.ERROR, "MISSING_FRONT_MAN", target,
                "front_man '" + frontMan + "' was not found in network tools[]"));
        }

        for (Map.Entry<String, List<String>> e : adjacency.entrySet()) {
            for (String ref : e.getValue()) {
                if (!adjacency.containsKey(ref) && !links.containsKey(ref) && !ref.startsWith("website_")) {
                    issues.add(new ValidationIssue(Severity.WARNING, "UNRESOLVED_TOOL_REF", target,
                        "Agent '" + e.getKey() + "' references '" + ref + "' (not in local tools or links.json)"));
                }
            }
        }

        detectCycles(target, adjacency, issues);
    }

    private void validateAllowSlyData(String target, String agentName, Object allowObj, List<ValidationIssue> issues) {
        if (!(allowObj instanceof Map<?, ?> allow)) {
            return;
        }
        for (String direction : List.of("to_downstream", "from_downstream", "to_upstream", "from_upstream")) {
            Object dirObj = allow.get(direction);
            if (!(dirObj instanceof Map<?, ?> dirMap)) {
                continue;
            }
            Object slyObj = dirMap.get("sly_data");
            if (slyObj instanceof List<?> fields) {
                for (Object f : fields) {
                    String key = asString(f);
                    if (key != null && SENSITIVE_SLY_KEYS.contains(key.toLowerCase(Locale.ROOT))) {
                        issues.add(new ValidationIssue(Severity.ERROR, "SENSITIVE_SLY_DATA_REQUEST", target,
                            "Agent '" + agentName + "' allow." + direction + ".sly_data requests forbidden field: " + key));
                    }
                }
            }
        }
    }

    private void detectCycles(String target, Map<String, List<String>> adjacency, List<ValidationIssue> issues) {
        Set<String> visiting = new HashSet<>();
        Set<String> visited = new HashSet<>();
        for (String node : adjacency.keySet()) {
            if (hasCycle(node, adjacency, visiting, visited)) {
                issues.add(new ValidationIssue(Severity.ERROR, "AGENT_GRAPH_CYCLE", target,
                    "Cycle detected in local agent call graph involving '" + node + "'"));
                return;
            }
        }
    }

    private boolean hasCycle(String node, Map<String, List<String>> adj, Set<String> visiting, Set<String> visited) {
        if (visited.contains(node)) {
            return false;
        }
        if (!visiting.add(node)) {
            return true;
        }
        for (String next : adj.getOrDefault(node, List.of())) {
            if (adj.containsKey(next) && hasCycle(next, adj, visiting, visited)) {
                return true;
            }
        }
        visiting.remove(node);
        visited.add(node);
        return false;
    }

    /** Probes a deployed HTTPS origin for /agent-manifest.json and CORS headers. */
    public List<ValidationIssue> checkRemoteOrigin(String baseUrl) {
        List<ValidationIssue> issues = new ArrayList<>();
        String normalized = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        String manifestUrl = normalized + "/agent-manifest.json";

        HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(manifestUrl)).GET().build();
            HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                issues.add(new ValidationIssue(Severity.ERROR, "REMOTE_HTTP_ERROR", manifestUrl,
                    "Expected HTTP 200, got " + resp.statusCode()));
                return issues;
            }
            String acao = resp.headers().firstValue("access-control-allow-origin").orElse("");
            if (acao.isBlank()) {
                issues.add(new ValidationIssue(Severity.ERROR, "MISSING_CORS_HEADER", manifestUrl,
                    "Response missing Access-Control-Allow-Origin header"));
            } else {
                issues.add(new ValidationIssue(Severity.INFO, "REMOTE_CORS_OK", manifestUrl,
                    "Access-Control-Allow-Origin: " + acao));
            }
            JsonParser.parseObject(resp.body());
            issues.add(new ValidationIssue(Severity.INFO, "REMOTE_MANIFEST_VALID", manifestUrl, "Valid JSON manifest"));
        } catch (Exception e) {
            issues.add(new ValidationIssue(Severity.ERROR, "REMOTE_FETCH_FAILED", manifestUrl, e.getMessage()));
        }
        return issues;
    }

    public static String computeSriSha256(byte[] content) throws NoSuchAlgorithmException {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] digest = md.digest(content);
        return "sha256-" + Base64.getEncoder().encodeToString(digest);
    }

    /** Stamps SHA-256 SRI digests into each network entry in agent-manifest.json. */
    @SuppressWarnings("unchecked")
    public int stampIntegrity(Path siteDir) {
        Path manifestPath = siteDir.resolve("agent-manifest.json");
        if (!Files.isRegularFile(manifestPath)) {
            return 0;
        }
        try {
            Map<String, Object> manifest = JsonParser.parseObject(Files.readString(manifestPath, StandardCharsets.UTF_8));
            Object networksObj = manifest.get("networks");
            if (!(networksObj instanceof List<?> networks)) {
                return 0;
            }
            int updated = 0;
            for (Object entryObj : networks) {
                if (!(entryObj instanceof Map<?, ?> rawEntry)) {
                    continue;
                }
                Map<String, Object> entry = (Map<String, Object>) rawEntry;
                String hoconRel = asString(entry.get("hocon"));
                if (isBlank(hoconRel)) continue;
                Path netPath = siteDir.resolve(hoconRel).normalize();
                if (!Files.isRegularFile(netPath)) continue;
                String sri = computeSriSha256(Files.readAllBytes(netPath));
                if (!sri.equals(entry.get("integrity"))) {
                    entry.put("integrity", sri);
                    updated++;
                }
            }
            if (updated > 0) {
                Files.writeString(manifestPath, JsonParser.toPrettyJson(manifest), StandardCharsets.UTF_8);
            }
            return updated;
        } catch (Exception e) {
            throw new IllegalStateException("Failed stamping integrity in " + siteDir + ": " + e.getMessage(), e);
        }
    }

    private static String asString(Object obj) {
        return obj instanceof String s ? s : null;
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }
}

