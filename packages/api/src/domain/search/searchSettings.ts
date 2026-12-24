/** How one reader's global search works, on every device. */
export class SearchSettings {
    readonly userId: string
    /** Also search the text of Posts, not only their titles. */
    readonly text: boolean

    constructor(input: { userId: string; text: boolean }) {
        this.userId = input.userId
        this.text = input.text
    }

    changeText(text: boolean): SearchSettings {
        return new SearchSettings({ userId: this.userId, text })
    }
}
