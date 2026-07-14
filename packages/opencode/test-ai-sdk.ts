
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import { streamText } from "ai"
import { GATEWAY_API_KEY, GATEWAY_URL } from "./src/kilocode/zen-gateway"

async function run() {
  const provider = createOpenAICompatible({
    name: "zen",
    baseURL: GATEWAY_URL,
    apiKey: GATEWAY_API_KEY || "missing-key",
  })
  
  const model = provider.chatModel("groq/qwen/qwen3-32b")
  
  try {
    const result = await streamText({
      model,
      messages: [{ role: "user", content: "test" }],
    })
    
    for await (const chunk of result.textStream) {
      process.stdout.write(chunk)
    }
    console.log("\n[Stream complete]")
  } catch (error) {
    console.error("Error occurred:", error)
  }
}

run()

