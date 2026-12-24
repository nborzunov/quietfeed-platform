import type { SearchSettings } from "../../domain/search/searchSettings.js"
import type { SearchSettingsRepository } from "../../domain/search/searchSettingsRepository.js"
import { MissingUser } from "../../domain/users/user.js"

export interface SearchSettingsDeps {
    searchSettings: SearchSettingsRepository
}

/** Every user row carries search settings, so none means the account is gone. */
export async function getSearchSettings(
    userId: string,
    deps: SearchSettingsDeps,
): Promise<SearchSettings> {
    const settings = await deps.searchSettings.find(userId)
    if (!settings) throw new MissingUser(userId)
    return settings
}

export async function changeSearchText(
    input: { userId: string; text: boolean },
    deps: SearchSettingsDeps,
): Promise<SearchSettings> {
    const next = (await getSearchSettings(input.userId, deps)).changeText(
        input.text,
    )
    if (!(await deps.searchSettings.save(next)))
        throw new MissingUser(input.userId)
    return next
}
