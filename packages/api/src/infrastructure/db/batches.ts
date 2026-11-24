/** Bound parameters per statement well below PostgreSQL's protocol limit. */
export function* batches<T>(rows: readonly T[], size = 500): Generator<T[]> {
    for (let offset = 0; offset < rows.length; offset += size)
        yield rows.slice(offset, offset + size)
}
