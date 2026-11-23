import type { EmailTemplates } from "../../../application/delivery/deliveryDeps.js"
import type { DigestRepository } from "../../../domain/digests/digestRepository.js"
import type { ImageAssetRepository } from "../../../domain/images/imageAssetRepository.js"
import type { PostRepository } from "../../../domain/posts/postRepository.js"
import type { SourceRepository } from "../../../domain/sources/sourceRepository.js"

/** What templates may read to render their body. */
export interface EmailTemplateDeps {
    posts: PostRepository
    sources: SourceRepository
    digests: DigestRepository
    imageAssets: ImageAssetRepository
}

/**
 * The email template for each kind. Register a kind by adding its entry here
 * (see `deliveryDeps.ts` for `EmailTemplate` and `layout.ts` for the helpers).
 * A kind without an entry is never sent: its deliveries are marked failed.
 */
export function emailTemplates(_deps: EmailTemplateDeps): EmailTemplates {
    return {}
}
