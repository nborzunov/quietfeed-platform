import assert from "node:assert/strict"
import { test } from "node:test"
import { crc32, deflateSync } from "node:zlib"
import sharp from "sharp"
import { ImageRejected } from "../../application/images/imageArchive.js"
import { createSharpImageProcessor } from "./sharpImageProcessor.js"

function chunk(type: string, data: Buffer): Buffer {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, "ascii"), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
}

/**
 * A decompression bomb: a tiny PNG whose header claims width x height pixels.
 * Its IDAT is a few compressed rows of zeros, so the file stays small while a
 * decoder that trusted the header would allocate gigabytes.
 */
function pngBomb(width: number, height: number): Buffer {
    const header = Buffer.alloc(13)
    header.writeUInt32BE(width, 0)
    header.writeUInt32BE(height, 4)
    header[8] = 8 // bit depth
    header[9] = 0 // greyscale
    const rows = deflateSync(Buffer.alloc((width + 1) * 4))
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", header),
        chunk("IDAT", rows),
        chunk("IEND", Buffer.alloc(0)),
    ])
}

async function rejects(bytes: Buffer, pattern: RegExp) {
    await assert.rejects(
        createSharpImageProcessor().process(bytes),
        (error: unknown) => {
            assert.ok(error instanceof ImageRejected, String(error))
            assert.match(error.message, pattern)
            return true
        },
    )
}

test("a large image becomes 160/480/1200 px WebP variants and no original (#80)", async () => {
    const original = await sharp({
        create: {
            width: 2000,
            height: 1000,
            channels: 3,
            background: "#3366cc",
        },
    })
        .jpeg()
        .toBuffer()
    const files = await createSharpImageProcessor().process(original)

    const byVariant = new Map(files.map((file) => [file.variant, file]))
    assert.deepEqual([...byVariant.keys()], ["160", "480", "1200"])
    for (const width of [160, 480, 1200]) {
        const file = byVariant.get(String(width) as "160")!
        assert.equal(file.contentType, "image/webp")
        const metadata = await sharp(file.bytes).metadata()
        assert.equal(metadata.format, "webp")
        assert.equal(metadata.width, width)
    }
})

test("small images are never enlarged", async () => {
    const original = await sharp({
        create: {
            width: 100,
            height: 50,
            channels: 4,
            background: "#00000000",
        },
    })
        .png()
        .toBuffer()
    const files = await createSharpImageProcessor().process(original)
    for (const file of files) {
        assert.equal((await sharp(file.bytes).metadata()).width, 100)
    }
})

async function jpeg(width: number, height: number, orientation?: number) {
    const image = sharp({
        create: { width, height, channels: 3, background: "#cc6633" },
    }).jpeg()
    return (
        orientation ? image.withMetadata({ orientation }) : image
    ).toBuffer()
}

test("a size the image is no wider than shares one file with every larger size (#80)", async () => {
    const files = await createSharpImageProcessor().process(
        await jpeg(320, 180),
    )
    assert.deepEqual(
        files.map((file) => [file.variant, file.sizes]),
        [
            ["160", [160]],
            ["480", [480, 1200]],
        ],
    )
    assert.equal((await sharp(files[1]!.bytes).metadata()).width, 320)
})

test("only the requested sizes are written (#80)", async () => {
    const processor = createSharpImageProcessor()
    const artwork = await processor.process(await jpeg(640, 640), [160, 480])
    assert.deepEqual(
        artwork.map((file) => file.sizes),
        [[160], [480]],
    )
    const inline = await processor.process(await jpeg(2000, 1000), [1200])
    assert.deepEqual(
        inline.map((file) => file.variant),
        ["1200"],
    )
    assert.equal((await sharp(inline[0]!.bytes).metadata()).width, 1200)
})

test("the same small picture gets one key under any use (review round 1, #80)", async () => {
    const processor = createSharpImageProcessor()
    const thumb = await jpeg(320, 180)
    const [inline] = await processor.process(thumb, [1200])
    const artwork = await processor.process(thumb, [160, 480])
    assert.equal(inline?.variant, "480")
    assert.deepEqual(inline?.sizes, [1200])
    assert.equal(artwork[1]?.variant, "480")
    assert.deepEqual(inline?.bytes, artwork[1]?.bytes)
})

test("collapsing reads the width the picture is shown at, after EXIF rotation (#80)", async () => {
    // Stored 1000×300, shown 300×1000: 480 and 1200 would both be 300 wide.
    const files = await createSharpImageProcessor().process(
        await jpeg(1000, 300, 6),
    )
    assert.deepEqual(
        files.map((file) => file.sizes),
        [[160], [480, 1200]],
    )
    assert.equal((await sharp(files[1]!.bytes).metadata()).width, 300)
})

test("decompression bombs are refused by the pixel limit", async () => {
    const bomb = pngBomb(50_000, 50_000)
    assert.ok(bomb.length < 10_000, `bomb is ${bomb.length} bytes`)
    await rejects(bomb, /pixel limit/)
    await rejects(pngBomb(10_000, 4_001), /pixel limit/)
})

test("non-image bytes, SVG and unsupported formats are refused", async () => {
    await rejects(
        Buffer.from("<html><body>hi</body></html>"),
        /could not be read|not supported/,
    )
    await rejects(
        Buffer.from(
            "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10'/></svg>",
        ),
        /not supported/,
    )
    const tiff = await sharp({
        create: { width: 10, height: 10, channels: 3, background: "#ffffff" },
    })
        .tiff()
        .toBuffer()
    await rejects(tiff, /not supported/)
    await rejects(Buffer.alloc(0), /could not be read/)
})

test("animated GIFs keep their frames in the WebP variants", async () => {
    const frame = (background: string) =>
        sharp({ create: { width: 600, height: 300, channels: 3, background } })
            .png()
            .toBuffer()
    const gif = await sharp([await frame("#ff0000"), await frame("#0000ff")], {
        join: { animated: true },
    })
        .gif()
        .toBuffer()
    const files = await createSharpImageProcessor().process(gif)
    const variant = files.find((file) => file.variant === "480")!
    const metadata = await sharp(variant.bytes, { animated: true }).metadata()
    assert.equal(metadata.pages, 2)
    assert.equal(metadata.width, 480)
})
