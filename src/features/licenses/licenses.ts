import licensesCsv from './licenses.csv?raw'

/** One third-party package, crate, font or icon set that ships in the app. */
export interface LicenseRow {
  readonly software: string
  readonly version: string
  readonly license: string
  /** The software's own page. */
  readonly softwareUrl: string
  /** The page of its license (the SPDX page, or the software's page when the license has none). */
  readonly licenseUrl: string
}

export const LICENSE_HEADER = 'software,version,license,software_url,license_url'

/** One CSV record split into fields; a field in double quotes may hold commas and doubled quotes. */
function fieldsOf(line: string): string[] {
  const fields: string[] = []
  let field = ''
  let quoted = false
  for (let at = 0; at < line.length; at++) {
    const ch = line[at]
    if (quoted) {
      if (ch === '"' && line[at + 1] === '"') {
        field += '"'
        at++
      } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      fields.push(field)
      field = ''
    } else field += ch
  }
  fields.push(field)
  return fields
}

/** Reads the CSV `scripts/build-licenses.mjs` writes. Throws on a row that does not have five columns. */
export function parseLicenses(text: string): LicenseRow[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
  const [head, ...body] = lines
  if (head !== LICENSE_HEADER) throw new Error(`licenses.csv must start with ${LICENSE_HEADER}`)
  return body.map((line) => {
    const [software, version, license, softwareUrl, licenseUrl, ...rest] = fieldsOf(line)
    if (
      software === undefined ||
      version === undefined ||
      license === undefined ||
      softwareUrl === undefined ||
      licenseUrl === undefined ||
      rest.length > 0
    ) {
      throw new Error(`licenses.csv: five columns needed: ${line}`)
    }
    return { software, version, license, softwareUrl, licenseUrl }
  })
}

/** Every third-party item that ships, in the order of the file (alphabetical by name, then version). */
export const LICENSES: readonly LicenseRow[] = parseLicenses(licensesCsv)
