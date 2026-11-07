export type Transaction = <T>(work: () => Promise<T>) => Promise<T>
