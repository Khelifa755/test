
import { LLM, Message, SystemPart, ToolCallPart, ToolDefinition, ToolResultPart } from "@opencode-ai/llm"
import { OpenAICompatible } from "@opencode-ai/llm/providers"
import { GATEWAY_API_KEY, GATEWAY_URL } from "./src/kilocode/zen-gateway"

async function run() {
  const model = OpenAICompatible.configure({
    provider: "zen",
    baseURL: GATEWAY_URL,
    apiKey: GATEWAY_API_KEY || "missing-key",
  }).model("auto") // Note: "auto"!
  
  try {
    const stream = await LLM.stream({
      model,
      messages: [Message.user([{ type: "text", text: "test" }])],
    })
    
    let hasOutput = false;
    for await (const chunk of stream) {
      if (chunk.type === "text") {
        hasOutput = true;
        process.stdout.write(chunk.text)
      }
    }
    console.log("\n[Stream complete. Has output:", hasOutput, "]")
  } catch (error) {
    console.error("Error occurred:", error)
  }
}

run()

