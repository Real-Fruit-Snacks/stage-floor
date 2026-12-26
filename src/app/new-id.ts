/** An id for something Hive keeps for every device. It replaces an entry whose id it knows, so the time alone will not do. */
export const newId = (prefix: string): string => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
