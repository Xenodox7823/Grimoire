export class Environment<T> {
  private readonly values = new Map<string, T>();

  constructor(private readonly enclosing?: Environment<T>) {}

  public define(name: string, value: T): void {
    this.values.set(name, value);
  }

  public defineAll(entries: Iterable<readonly [string, T]>): void {
    for (const [name, value] of entries) {
      this.define(name, value);
    }
  }

  public entries(): IterableIterator<[string, T]> {
    return this.values.entries();
  }

  public lookupLocal(name: string): T | undefined {
    return this.values.get(name);
  }

  public hasLocal(name: string): boolean {
    return this.values.has(name);
  }

  public assign(name: string, value: T): boolean {
    if (this.values.has(name)) {
      this.values.set(name, value);
      return true;
    }

    if (this.enclosing !== undefined) {
      return this.enclosing.assign(name, value);
    }

    return false;
  }

  public lookup(name: string): T | undefined {
    if (this.values.has(name)) {
      return this.values.get(name);
    }

    return this.enclosing?.lookup(name);
  }
}
