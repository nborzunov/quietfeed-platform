export function collectionOrder(
    collection: "favorite" | "later",
    a: { favoriteAt?: Date; laterAt?: Date; postId: string },
    b: { favoriteAt?: Date; laterAt?: Date; postId: string },
): number {
    const order =
        collection === "favorite"
            ? (b.favoriteAt?.getTime() ?? 0) - (a.favoriteAt?.getTime() ?? 0)
            : (a.laterAt?.getTime() ?? 0) - (b.laterAt?.getTime() ?? 0)
    return order || a.postId.localeCompare(b.postId)
}
