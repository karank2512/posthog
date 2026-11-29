import { saveDashboard } from '../dashboard/document/sharedPanels'
import { validateDashboard } from '../dashboard/document/validateDashboard'
import { DEFAULT_PANELS } from '../panels/defaultPanels'
import { grafanaRoot, importGrafana } from './grafanaImport'
import type { ImportResult } from './importReport'
import { importNewRelic, isNewRelic } from './newRelicImport'

export type { ImportResult } from './importReport'

// The boards API refuses a larger document, measured as Python's `json.dumps` writes it, and so every autosave would fail.
const MAX_BOARD_SPEC_BYTES = 1_000_000

function savedSize(result: ImportResult): number {
    const json = JSON.stringify(saveDashboard(result.dashboard))
    // `json.dumps` writes each UTF-16 unit above ASCII as a six-character `\uXXXX` escape.
    return json.length + 5 * (json.match(/[^\x00-\x7f]/g)?.length ?? 0)
}

/**
 * Reads a pasted or uploaded export and converts it with the importer for its source. Text before the JSON, such as
 * a line copied along with it, is skipped.
 */
export function importDashboard(text: string): ImportResult | { error: string } {
    const result = convert(text)
    if ('error' in result) {
        return result
    }
    // A tile the query batch endpoint rejects fails every other tile's query in the same batch, so it can't open.
    const [problem] = validateDashboard(result.dashboard, DEFAULT_PANELS)
    if (problem) {
        return { error: `This board can't be opened: ${problem.path}: ${problem.message}` }
    }
    if (savedSize(result) > MAX_BOARD_SPEC_BYTES) {
        return {
            error: 'This board is too large to save. Remove some text panels or tiles from the export and try again.',
        }
    }
    return result
}

function convert(text: string): ImportResult | { error: string } {
    const parsed = parseJson(text)
    if (parsed === undefined) {
        return { error: "This isn't JSON. Paste a Grafana or New Relic dashboard export." }
    }
    try {
        if (isNewRelic(parsed)) {
            return importNewRelic(parsed)
        }
        const root = grafanaRoot(parsed)
        if (root && (Array.isArray(root.panels) || Array.isArray(root.rows) || (root.elements && root.layout))) {
            return importGrafana(parsed)
        }
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) }
    }
    return { error: "This doesn't look like a Grafana or New Relic dashboard export." }
}

function parseJson(text: string): any | undefined {
    for (const start of [0, text.indexOf('{')]) {
        if (start < 0) {
            continue
        }
        try {
            return JSON.parse(text.slice(start))
        } catch {
            continue
        }
    }
    return undefined
}
