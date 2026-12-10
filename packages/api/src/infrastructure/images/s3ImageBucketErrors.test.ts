import assert from "node:assert/strict"
import { test } from "node:test"
import { S3ImageBucket } from "./s3ImageBucket.js"

function bucketFailingWith(error: Error) {
    const bucket = new S3ImageBucket({ bucket: "b", region: "us-east-1" })
    bucket.client.send = (async () => {
        throw error
    }) as typeof bucket.client.send
    return bucket
}

function s3Error(name: string, status: number) {
    return Object.assign(new Error(name), {
        name,
        $metadata: { httpStatusCode: status },
    })
}

test("a GET answered NoSuchKey or NotFound reads as a missing object (#80)", async () => {
    for (const error of [s3Error("NoSuchKey", 404), s3Error("NotFound", 404)]) {
        const bucket = bucketFailingWith(error)
        assert.equal(await bucket.get("images/x/original.jpg"), null)
        bucket.close()
    }
})

test("a GET refused for the bucket, not the object, throws so a misconfigured prune fails loudly (#80)", async () => {
    for (const error of [
        s3Error("AccessDenied", 403),
        s3Error("NoSuchBucket", 404),
        s3Error("UnknownError", 404),
        s3Error("InternalError", 500),
    ]) {
        const bucket = bucketFailingWith(error)
        await assert.rejects(
            bucket.get("images/x/original.jpg"),
            new RegExp(error.name),
        )
        bucket.close()
    }
})
