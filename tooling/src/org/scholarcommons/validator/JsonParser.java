package org.scholarcommons.validator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Minimal, strict RFC 8259 recursive-descent JSON parser using only JDK 17 standard types.
 */
public final class JsonParser {
    private final String input;
    private int pos;
    private int line = 1;
    private int col = 1;

    private JsonParser(String input) {
        this.input = input;
    }

    /** Parses a JSON string into Map, List, String, Number, Boolean, or null. */
    public static Object parse(String json) {
        if (json == null) {
            throw new IllegalArgumentException("JSON input cannot be null");
        }
        JsonParser parser = new JsonParser(json);
        parser.skipWhitespace();
        Object value = parser.readValue();
        parser.skipWhitespace();
        if (parser.pos < parser.input.length()) {
            throw parser.error("Unexpected trailing characters after JSON value");
        }
        return value;
    }

    @SuppressWarnings("unchecked")
    public static Map<String, Object> parseObject(String json) {
        Object val = parse(json);
        if (!(val instanceof Map<?, ?>)) {
            throw new IllegalArgumentException("Expected top-level JSON object");
        }
        return (Map<String, Object>) val;
    }

    private Object readValue() {
        skipWhitespace();
        if (pos >= input.length()) {
            throw error("Unexpected end of JSON input");
        }
        char c = input.charAt(pos);
        return switch (c) {
            case '{' -> readObject();
            case '[' -> readArray();
            case '"' -> readString();
            case 't', 'f' -> readBoolean();
            case 'n' -> readNull();
            default -> {
                if (c == '-' || (c >= '0' && c <= '9')) {
                    yield readNumber();
                }
                throw error("Unexpected character '" + c + "'");
            }
        };
    }

    private Map<String, Object> readObject() {
        expect('{');
        Map<String, Object> map = new LinkedHashMap<>();
        skipWhitespace();
        if (peek('}')) {
            advance();
            return map;
        }
        while (true) {
            skipWhitespace();
            if (!peek('"')) {
                throw error("Expected object key string");
            }
            String key = readString();
            skipWhitespace();
            expect(':');
            Object value = readValue();
            map.put(key, value);
            skipWhitespace();
            if (peek(',')) {
                advance();
            } else if (peek('}')) {
                advance();
                return map;
            } else {
                throw error("Expected ',' or '}' in object");
            }
        }
    }

    private List<Object> readArray() {
        expect('[');
        List<Object> list = new ArrayList<>();
        skipWhitespace();
        if (peek(']')) {
            advance();
            return list;
        }
        while (true) {
            list.add(readValue());
            skipWhitespace();
            if (peek(',')) {
                advance();
            } else if (peek(']')) {
                advance();
                return list;
            } else {
                throw error("Expected ',' or ']' in array");
            }
        }
    }

    private String readString() {
        expect('"');
        StringBuilder sb = new StringBuilder();
        while (pos < input.length()) {
            char c = advance();
            if (c == '"') {
                return sb.toString();
            }
            if (c == '\\') {
                if (pos >= input.length()) {
                    throw error("Unterminated escape sequence");
                }
                char esc = advance();
                switch (esc) {
                    case '"', '\\', '/' -> sb.append(esc);
                    case 'b' -> sb.append('\b');
                    case 'f' -> sb.append('\f');
                    case 'n' -> sb.append('\n');
                    case 'r' -> sb.append('\r');
                    case 't' -> sb.append('\t');
                    case 'u' -> {
                        if (pos + 4 > input.length()) {
                            throw error("Invalid unicode escape");
                        }
                        String hex = input.substring(pos, pos + 4);
                        pos += 4;
                        col += 4;
                        sb.append((char) Integer.parseInt(hex, 16));
                    }
                    default -> throw error("Invalid escape '\\" + esc + "'");
                }
            } else if (c < 0x20) {
                throw error("Unescaped control character in string");
            } else {
                sb.append(c);
            }
        }
        throw error("Unterminated string literal");
    }

    private Boolean readBoolean() {
        if (input.startsWith("true", pos)) {
            advanceN(4);
            return Boolean.TRUE;
        }
        if (input.startsWith("false", pos)) {
            advanceN(5);
            return Boolean.FALSE;
        }
        throw error("Invalid boolean literal");
    }

    private Object readNull() {
        if (input.startsWith("null", pos)) {
            advanceN(4);
            return null;
        }
        throw error("Invalid null literal");
    }

    private Number readNumber() {
        int start = pos;
        if (peek('-')) {
            advance();
        }
        if (pos >= input.length() || !Character.isDigit(input.charAt(pos))) {
            throw error("Invalid number");
        }
        if (input.charAt(pos) == '0') {
            advance();
        } else {
            while (pos < input.length() && Character.isDigit(input.charAt(pos))) {
                advance();
            }
        }
        boolean isFloat = false;
        if (peek('.')) {
            isFloat = true;
            advance();
            if (pos >= input.length() || !Character.isDigit(input.charAt(pos))) {
                throw error("Invalid fractional number");
            }
            while (pos < input.length() && Character.isDigit(input.charAt(pos))) {
                advance();
            }
        }
        if (peek('e') || peek('E')) {
            isFloat = true;
            advance();
            if (peek('+') || peek('-')) {
                advance();
            }
            if (pos >= input.length() || !Character.isDigit(input.charAt(pos))) {
                throw error("Invalid exponent");
            }
            while (pos < input.length() && Character.isDigit(input.charAt(pos))) {
                advance();
            }
        }
        String raw = input.substring(start, pos);
        return isFloat ? Double.parseDouble(raw) : Long.parseLong(raw);
    }

    private void skipWhitespace() {
        while (pos < input.length()) {
            char c = input.charAt(pos);
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
                advance();
            } else {
                break;
            }
        }
    }

    private boolean peek(char expected) {
        return pos < input.length() && input.charAt(pos) == expected;
    }

    private void expect(char expected) {
        if (pos >= input.length() || input.charAt(pos) != expected) {
            throw error("Expected '" + expected + "'");
        }
        advance();
    }

    private char advance() {
        char c = input.charAt(pos++);
        if (c == '\n') {
            line++;
            col = 1;
        } else {
            col++;
        }
        return c;
    }

    private void advanceN(int n) {
        for (int i = 0; i < n; i++) {
            advance();
        }
    }

    private IllegalArgumentException error(String message) {
        return new IllegalArgumentException(message + " at line " + line + ", col " + col);
    }

    /** Serializes parsed JSON structures into deterministic 2-space indented JSON. */
    public static String toPrettyJson(Object value) {
        StringBuilder sb = new StringBuilder();
        writeJson(value, sb, 0);
        sb.append('\n');
        return sb.toString();
    }

    private static void writeJson(Object value, StringBuilder sb, int indent) {
        if (value == null) {
            sb.append("null");
        } else if (value instanceof Boolean || value instanceof Number) {
            sb.append(value);
        } else if (value instanceof String s) {
            writeEscapedString(s, sb);
        } else if (value instanceof Map<?, ?> map) {
            if (map.isEmpty()) {
                sb.append("{}");
                return;
            }
            sb.append("{\n");
            int idx = 0;
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                appendIndent(sb, indent + 2);
                writeEscapedString(String.valueOf(entry.getKey()), sb);
                sb.append(": ");
                writeJson(entry.getValue(), sb, indent + 2);
                if (++idx < map.size()) sb.append(',');
                sb.append('\n');
            }
            appendIndent(sb, indent);
            sb.append('}');
        } else if (value instanceof List<?> list) {
            if (list.isEmpty()) {
                sb.append("[]");
                return;
            }
            sb.append("[\n");
            for (int i = 0; i < list.size(); i++) {
                appendIndent(sb, indent + 2);
                writeJson(list.get(i), sb, indent + 2);
                if (i + 1 < list.size()) sb.append(',');
                sb.append('\n');
            }
            appendIndent(sb, indent);
            sb.append(']');
        }
    }

    private static void appendIndent(StringBuilder sb, int spaces) {
        sb.append(" ".repeat(spaces));
    }

    private static void writeEscapedString(String s, StringBuilder sb) {
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        sb.append('"');
    }
}

