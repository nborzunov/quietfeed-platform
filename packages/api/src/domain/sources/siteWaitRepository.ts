/** The sites that asked us to wait (`siteOf`), and until when. */
export interface SiteWaitRepository {
    /** Holds every Source of the site; an earlier, longer wait stays. */
    hold(site: string, until: Date): Promise<void>
    /** When the site's wait ends; undefined when none is running at `now`. */
    heldUntil(site: string, now: Date): Promise<Date | undefined>
}
