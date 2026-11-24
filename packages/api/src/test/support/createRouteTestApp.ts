import type { TestContext } from "node:test"
import cookie from "@fastify/cookie"
import {
    serializerCompiler,
    validatorCompiler,
    type FastifyPluginAsyncZod,
} from "@fastify/type-provider-zod"
import Fastify from "fastify"

export async function createRouteTestApp(
    t: TestContext,
    ...routes: FastifyPluginAsyncZod[]
) {
    const app = Fastify({ logger: false })
    t.after(() => app.close())
    app.setValidatorCompiler(validatorCompiler)
    app.setSerializerCompiler(serializerCompiler)
    app.register(cookie)
    for (const route of routes) app.register(route)
    await app.ready()
    return app
}
