import { Pinecone } from "@pinecone-database/pinecone";

const apiKey = process.env.PINECONE_API_KEY;

if (!apiKey) {
  throw new Error("PINECONE_API_KEY is not configured");
}

export const pinecone = new Pinecone({
  apiKey,
  environment: process.env.PINECONE_ENVIRONMENT ?? "gcp-starter",
});
