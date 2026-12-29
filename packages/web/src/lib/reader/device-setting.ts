/** A setting kept in this browser; null when none is stored or storage is off. */
export function readSetting(key: string): string | null {
	try {
		return localStorage.getItem(key)
	} catch {
		/* Storage is optional. */
		return null
	}
}

/** Stores a setting; the standard value is stored as nothing. */
export function saveSetting(key: string, value: string, standard: string) {
	try {
		if (value === standard) localStorage.removeItem(key)
		else localStorage.setItem(key, value)
	} catch {
		/* Storage is optional. */
	}
}
