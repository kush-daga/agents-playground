// Custom tools for the playground agent.
//
// Each tool is defined once in `toolSpecs` with:
//   - the zod schema the SDK uses to validate the agent's tool calls
//   - human-readable param docs the UI shows in the "Tools" panel
//   - the handler that actually runs when the agent calls the tool
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

export const SERVER_NAME = "playground";

const round2 = (n) => Math.round(n * 100) / 100;

const toolSpecs = [
  {
    name: "calculator",
    description:
      "Perform one basic arithmetic operation on two numbers (add, subtract, multiply, or divide).",
    params: [
      { name: "a", type: "number", description: "First number" },
      { name: "b", type: "number", description: "Second number" },
      {
        name: "operation",
        type: '"add" | "subtract" | "multiply" | "divide"',
        description: "Which operation to perform",
      },
    ],
    schema: {
      a: z.number().describe("First number"),
      b: z.number().describe("Second number"),
      operation: z
        .enum(["add", "subtract", "multiply", "divide"])
        .describe("Which operation to perform"),
    },
    handler: async ({ a, b, operation }) => {
      const ops = {
        add: [a + b, "+"],
        subtract: [a - b, "−"],
        multiply: [a * b, "×"],
        divide: [b === 0 ? null : a / b, "÷"],
      };
      const [result, symbol] = ops[operation];
      if (result === null) {
        return {
          content: [{ type: "text", text: "Error: cannot divide by zero." }],
          isError: true,
        };
      }
      return {
        content: [{ type: "text", text: `${a} ${symbol} ${b} = ${result}` }],
      };
    },
  },
  {
    name: "compound_interest",
    description:
      "Calculate how an investment grows with compound interest. Returns the final amount and total interest earned.",
    params: [
      { name: "principal", type: "number", description: "Starting amount, in dollars" },
      { name: "annualRatePercent", type: "number", description: "Annual interest rate as a percent (7 means 7%)" },
      { name: "years", type: "number", description: "How many years the money stays invested" },
      { name: "compoundsPerYear", type: "number (optional)", description: "Compounding periods per year — 12 = monthly (default), 1 = yearly" },
    ],
    schema: {
      principal: z.number().describe("Starting amount, in dollars"),
      annualRatePercent: z
        .number()
        .describe("Annual interest rate as a percent, e.g. 7 for 7%"),
      years: z.number().describe("How many years the money stays invested"),
      compoundsPerYear: z
        .number()
        .default(12)
        .describe("Compounding periods per year — 12 = monthly (default), 1 = yearly"),
    },
    handler: async ({ principal, annualRatePercent, years, compoundsPerYear }) => {
      const n = compoundsPerYear ?? 12;
      const r = annualRatePercent / 100;
      const finalAmount = principal * Math.pow(1 + r / n, n * years);
      const interest = finalAmount - principal;
      return {
        content: [
          {
            type: "text",
            text:
              `$${round2(principal).toLocaleString()} at ${annualRatePercent}% for ${years} years ` +
              `(compounded ${n}×/year) grows to $${round2(finalAmount).toLocaleString()}. ` +
              `Interest earned: $${round2(interest).toLocaleString()}.`,
          },
        ],
      };
    },
  },
  {
    name: "tip_split",
    description:
      "Given a bill amount, tip percentage, and number of people, calculate the tip, the total, and each person's share.",
    params: [
      { name: "billAmount", type: "number", description: "The bill before tip, in dollars" },
      { name: "tipPercent", type: "number (optional)", description: "Tip percentage (default 18)" },
      { name: "people", type: "number (optional)", description: "How many people are splitting (default 1)" },
    ],
    schema: {
      billAmount: z.number().describe("The bill before tip, in dollars"),
      tipPercent: z.number().default(18).describe("Tip percentage (default 18)"),
      people: z.number().default(1).describe("How many people are splitting (default 1)"),
    },
    handler: async ({ billAmount, tipPercent, people }) => {
      const tipPct = tipPercent ?? 18;
      const count = Math.max(1, Math.round(people ?? 1));
      const tip = billAmount * (tipPct / 100);
      const total = billAmount + tip;
      const perPerson = total / count;
      return {
        content: [
          {
            type: "text",
            text:
              `Bill $${round2(billAmount)} + ${tipPct}% tip ($${round2(tip)}) = $${round2(total)} total. ` +
              `Split ${count} ways: $${round2(perPerson)} per person.`,
          },
        ],
      };
    },
  },
];

// What the UI displays in the Tools panel.
export const toolCatalog = toolSpecs.map(({ name, description, params }) => ({
  name,
  fullName: `mcp__${SERVER_NAME}__${name}`,
  description,
  params,
}));

// The in-process MCP server the agent actually talks to.
export const playgroundServer = createSdkMcpServer({
  name: SERVER_NAME,
  version: "1.0.0",
  tools: toolSpecs.map((spec) =>
    tool(spec.name, spec.description, spec.schema, spec.handler)
  ),
});
