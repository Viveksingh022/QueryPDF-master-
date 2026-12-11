import { db } from "@/db";
import { SendMessageValidator } from "@/lib/validators/SendMessageValidator";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { OpenAIEmbeddings } from "@langchain/openai";
import { NextRequest } from "next/server";
import { pinecone } from "@/lib/pinecone";
import { PineconeStore } from "@langchain/pinecone";
import { openai } from "@/lib/openai";
import { OpenAIStream, StreamingTextResponse } from 'ai'

interface SearchResult {
  pageContent: string;
  metadata: {
    fileName: string;
  };
}

function customFilter(result: SearchResult, targetFileName: string): boolean {
  return result.metadata?.fileName === targetFileName;
}

function isAuthenticationError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 401
  );
}

function authenticationErrorResponse(): Response {
  return new Response(
    "The OpenAI API key is expired or invalid. Update OPENAI_API_KEY and restart the app.",
    { status: 401 }
  );
}

export const POST = async (req: NextRequest) => {
  // endpoint for asking a question to a PDF file

  const body = await req.json();
  const { getUser } = getKindeServerSession();
  const user = getUser();

  const { id: userId } = user;
  if (!userId) return new Response("unauthorized", { status: 401 });

  const { fileId, message } = SendMessageValidator.parse(body);

  const file = await db.file.findFirst({
    where: {
      id: fileId,
      userId,
    },
  });

  if (!file) return new Response("Not Found", { status: 404 });

  if (file.uploadStatus !== "SUCCESS" && file.uploadStatus !== "FAILED") {
    return new Response("PDF is still processing", { status: 409 });
  }

  await db.message.create({
    data: {
      text: message,
      isUserMessage: true,
      userId,
      fileId,
    },
  });

  let context = "";
  if (file.uploadStatus === "SUCCESS") {
    const embeddings = new OpenAIEmbeddings({
      apiKey: process.env.OPENAI_API_KEY,
    });
    const vectorStore = await PineconeStore.fromExistingIndex(embeddings, {
      pineconeIndex: pinecone.Index("querypdf"),
      namespace: file.id,
    });
    let results;
    try {
      results = await vectorStore.similaritySearch(message, 4);
    } catch (error) {
      if (isAuthenticationError(error)) return authenticationErrorResponse();
      throw error;
    }
    context = results.map((result) => result.pageContent).join("\n\n");
  }

  const prevMessage = await db.message.findMany({
    where : {
      fileId
    },
    orderBy : {
      createdAt : 'asc'
    }, 
    take : 6
  })

const formattedPrevMessages = prevMessage.map((msg) => ({
  role: msg.isUserMessage ? "user" as const : "assistant" as const,
  content: msg.text
}))
 let response;
 try {
   response = await openai.chat.completions.create({
  model: "gpt-3.5-turbo",
  temperature : 0,
  stream : true,
  messages: [
    {
      role: 'system',
      content:
        file.uploadStatus === "FAILED"
          ? "The PDF could not be processed, so you cannot access its contents. Answer using general knowledge when possible, and be clear that you cannot inspect the PDF."
          : "Use the provided PDF context and previous conversation to answer the user's question in markdown. If you don't know, say so and don't make up an answer.",
    },
    {
      role: 'user',
      content: `Use the following pieces of context (or previous conversaton if needed) to answer the users question in markdown format. \nIf you don't know the answer, just say that you don't know, don't try to make up an answer.
      
\n----------------\n

PREVIOUS CONVERSATION:
${formattedPrevMessages.map((message) => {
  if (message.role === 'user')
    return `User: ${message.content}\n`
  return `Assistant: ${message.content}\n`
})}

\n----------------\n

CONTEXT:
${context || "No PDF context is available."}

USER INPUT: ${message}`,
    },
  ],
   });
 } catch (error) {
   if (isAuthenticationError(error)) return authenticationErrorResponse();
   throw error;
 }
const stream = OpenAIStream(response, {
  async onCompletion(completion) {
    await db.message.create({
      data: {
        text: completion,
        isUserMessage: false,
        fileId,
        userId,
      },
    })
  },
})

return new StreamingTextResponse(stream)
};
