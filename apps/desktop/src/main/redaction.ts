/** OBS-1: replaces known secret values with `***` in every log line. */
export class Redactor {
  private secrets = new Set<string>();

  /** Replaces the tracked secrets (empty and very short values are ignored to avoid noise). */
  setSecrets(values: ReadonlyArray<string | undefined | null>): void {
    this.secrets = new Set(
      values.filter((v): v is string => typeof v === 'string' && v.length >= 3),
    );
  }

  add(value: string | undefined | null): void {
    if (typeof value === 'string' && value.length >= 3) this.secrets.add(value);
  }

  redact(text: string): string {
    let out = text;
    for (const secret of [...this.secrets].sort((a, b) => b.length - a.length)) {
      out = out.split(secret).join('***');
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret) out = out.split(encoded).join('***');
    }
    // Credentials embedded in URLs (proxy://user:pass@host) are always hidden.
    return out.replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)[^@\s/]+@/gi, '$1***@');
  }

  /** Redacts strings, errors and (shallowly serialised) objects in log arguments. */
  redactValue(value: unknown): unknown {
    if (typeof value === 'string') return this.redact(value);
    if (value instanceof Error) {
      const copy = new Error(this.redact(value.message));
      copy.name = value.name;
      if (value.stack) copy.stack = this.redact(value.stack);
      return copy;
    }
    if (value && typeof value === 'object') {
      try {
        return JSON.parse(this.redact(JSON.stringify(value))) as unknown;
      } catch {
        return value;
      }
    }
    return value;
  }
}
