export class CatalogVersion {
  constructor(
    readonly version: string,
    readonly updatedAt: string,
  ) {}

  equals(other: CatalogVersion): boolean {
    return this.version === other.version && this.updatedAt === other.updatedAt;
  }
}
