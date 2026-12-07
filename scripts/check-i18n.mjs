#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const MESSAGES_DIR = resolve(__dirname, "../src/i18n/messages");
const BASE_LOCALE = "en";
const TARGET_LOCALES = ["de", "fr", "ja", "ko", "zh", "pt", "ar"];

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getTypeName(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function extractPlaceholders(str) {
  // Ignore JSON-like blocks that start with "{" and contain quotes
  if (str.trim().startsWith("{") && str.includes('"')) {
    return [];
  }
  const matches = str.match(/\{[a-zA-Z0-9_]+\}/g) ?? [];
  return [...new Set(matches)].sort();
}

function loadJson(locale) {
  const filePath = resolve(MESSAGES_DIR, `${locale}.json`);
  const raw = readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

function countLeavesAndValidateBase(obj, prefix, errors) {
  let count = 0;
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) {
      if (Object.keys(value).length === 0) {
        errors.push(`[${BASE_LOCALE}] Empty object at "${path}"`);
      }
      count += countLeavesAndValidateBase(value, path, errors);
    } else if (typeof value === "string") {
      if (value.trim().length === 0) {
        errors.push(`[${BASE_LOCALE}] Empty string at "${path}"`);
      }
      count += 1;
    } else {
      errors.push(`[${BASE_LOCALE}] Unsupported value type (${getTypeName(value)}) at "${path}"`);
    }
  }
  return count;
}

function compareTrees(baseObj, targetObj, locale, prefix, errors) {
  let matchedLeaves = 0;
  const baseKeys = Object.keys(baseObj);
  const targetKeys = Object.keys(targetObj);
  const baseKeySet = new Set(baseKeys);

  for (const key of targetKeys) {
    if (!baseKeySet.has(key)) {
      const path = prefix ? `${prefix}.${key}` : key;
      errors.push(`[${locale}] Extra key not in ${BASE_LOCALE}.json: "${path}"`);
    }
  }

  for (const key of baseKeys) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!Object.prototype.hasOwnProperty.call(targetObj, key)) {
      errors.push(`[${locale}] Missing key: "${path}"`);
      continue;
    }

    const baseVal = baseObj[key];
    const targetVal = targetObj[key];

    if (isPlainObject(baseVal)) {
      if (!isPlainObject(targetVal)) {
        errors.push(
          `[${locale}] Type mismatch at "${path}": expected object, got ${getTypeName(targetVal)}`
        );
        continue;
      }
      matchedLeaves += compareTrees(baseVal, targetVal, locale, path, errors);
    } else if (typeof baseVal === "string") {
      if (typeof targetVal !== "string") {
        errors.push(
          `[${locale}] Type mismatch at "${path}": expected string, got ${getTypeName(targetVal)}`
        );
        continue;
      }
      if (targetVal.trim().length === 0) {
        errors.push(`[${locale}] Empty translation string at "${path}"`);
        continue;
      }

      const basePlaceholders = extractPlaceholders(baseVal);
      const targetPlaceholders = extractPlaceholders(targetVal);
      if (
        basePlaceholders.length !== targetPlaceholders.length ||
        basePlaceholders.some((p, i) => p !== targetPlaceholders[i])
      ) {
        errors.push(
          `[${locale}] Placeholder mismatch at "${path}": expected [${basePlaceholders.join(", ")}], got [${targetPlaceholders.join(", ")}]`
        );
        continue;
      }

      // Guard against accidental English copy-paste on long natural-language prose
      const trimmedBase = baseVal.trim();
      const isCodeOrUrl =
        trimmedBase.startsWith("http://") ||
        trimmedBase.startsWith("https://") ||
        trimmedBase.startsWith("{");
      if (!isCodeOrUrl && trimmedBase.length >= 30 && targetVal.trim() === trimmedBase) {
        errors.push(`[${locale}] Untranslated English prose detected at "${path}"`);
        continue;
      }

      matchedLeaves += 1;
    } else {
      if (getTypeName(baseVal) !== getTypeName(targetVal)) {
        errors.push(
          `[${locale}] Type mismatch at "${path}": expected ${getTypeName(baseVal)}, got ${getTypeName(targetVal)}`
        );
      }
    }
  }

  return matchedLeaves;
}

function main() {
  const errors = [];
  let baseMessages;

  try {
    baseMessages = loadJson(BASE_LOCALE);
  } catch (err) {
    console.error(`✗ Failed to load ${BASE_LOCALE}.json: ${err.message}`);
    process.exit(1);
  }

  if (!isPlainObject(baseMessages)) {
    console.error(`✗ ${BASE_LOCALE}.json root must be a JSON object.`);
    process.exit(1);
  }

  const totalBaseKeys = countLeavesAndValidateBase(baseMessages, "", errors);
  const summary = [`✓ ${BASE_LOCALE}.json: ${totalBaseKeys} canonical keys verified`];

  for (const locale of TARGET_LOCALES) {
    let targetMessages;
    try {
      targetMessages = loadJson(locale);
    } catch (err) {
      errors.push(`[${locale}] Failed to parse ${locale}.json: ${err.message}`);
      continue;
    }

    if (!isPlainObject(targetMessages)) {
      errors.push(`[${locale}] Root of ${locale}.json must be a JSON object.`);
      continue;
    }

    const localeErrorsBefore = errors.length;
    const matched = compareTrees(baseMessages, targetMessages, locale, "", errors);
    if (errors.length === localeErrorsBefore) {
      summary.push(`✓ ${locale}.json: ${matched}/${totalBaseKeys} keys matched (100%)`);
    } else {
      summary.push(
        `✗ ${locale}.json: ${matched}/${totalBaseKeys} keys matched (${errors.length - localeErrorsBefore} issue(s))`
      );
    }
  }

  console.log("A2ABench i18n parity check (8 locales):");
  for (const line of summary) {
    console.log(`  ${line}`);
  }

  if (errors.length > 0) {
    console.error(`\nFound ${errors.length} i18n validation error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`\nPASS: All 8 locales verified with 100% key, type, and placeholder parity.`);
}

main();
