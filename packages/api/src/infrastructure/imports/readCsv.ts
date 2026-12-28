/** The rows of a CSV file (RFC 4180): a quoted cell may hold commas, quotes and line breaks. */
export function readCsv(text: string): string[][] {
    const rows: string[][] = []
    let row: string[] = []
    // A cell and what ends it: a comma, a line break or the end of the file.
    const cells = /(?:"((?:[^"]|"")*)"|([^,\r\n]*))[^,\r\n]*(,|\r\n?|\n|$)/gy
    const source = text.replace(/^\uFEFF/, "")
    while (cells.lastIndex < source.length) {
        const [, quoted, plain, end] = cells.exec(source)!
        row.push(quoted?.replaceAll('""', '"') ?? plain ?? "")
        if (end === ",") continue
        rows.push(row)
        row = []
    }
    if (row.length > 0) rows.push([...row, ""])
    return rows
}
