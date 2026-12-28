import { generateVAPIDKeys } from "web-push"

const { publicKey, privateKey } = generateVAPIDKeys()
process.stdout.write(
    `VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`,
)
