import { db } from "@/db";
import { getKindeServerSession } from "@kinde-oss/kinde-auth-nextjs/server";
import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { OpenAIEmbeddings } from "@langchain/openai";
import { PineconeStore } from "@langchain/pinecone";
import { pinecone, PINECONE_INDEX_NAME } from "@/lib/pinecone";
import { loadPdfPages } from "@/lib/pdf";
import { getUserSubscriptionPlan } from "@/lib/stripe";
import { PLANS } from "@/app/config/stripe";

const f = createUploadthing();

const middleware = async () => {
  const { getUser } = getKindeServerSession();
  const user = getUser();
  if (!user || !user.id) throw new UploadThingError("Unauthorized");
  const subscriptionPlan = await getUserSubscriptionPlan();
  return { subscriptionPlan, userId: user.id };
};

const onUploadComplete = async ({
  metadata,
  file,
}: {
  metadata: Awaited<ReturnType<typeof middleware>>;
  file: { key: string; name: string; ufsUrl: string };
}) => {
  const isFileExist = await db.file.findFirst({ where: { key: file.key } });
  if (isFileExist) return;

  const createdFile = await db.file.create({
    data: {
      key: file.key,
      name: file.name,
      userId: metadata.userId,
      url: file.ufsUrl,
      uploadStatus: "PROCESSING",
    },
  });

  try {
    let response: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        response = await fetch(file.ufsUrl);
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }

    if (!response) throw new Error("PDF fetch failed after retries");
    if (!response.ok) throw new Error(`PDF fetch failed: ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());

    const pageLevelDocs = await loadPdfPages(buffer);
    const pagesAmt = pageLevelDocs.length;

    const { isSubscribed } = metadata.subscriptionPlan;
    const proLimit = PLANS.find((p) => p.name === "Pro")!.pagesPerPdf;
    const freeLimit = PLANS.find((p) => p.name === "Free")!.pagesPerPdf;
    const isExceeded = isSubscribed ? pagesAmt > proLimit : pagesAmt > freeLimit;

    if (isExceeded) {
      await db.file.update({
        data: { uploadStatus: "FAILED" },
        where: { id: createdFile.id },
      });
      return;
    }

    if (pageLevelDocs.every((d) => d.pageContent.trim().length === 0)) {
      throw new Error("PDF mein text nahi mila (scanned PDF ho sakti hai)");
    }

    const embeddings = new OpenAIEmbeddings({
      apiKey: process.env.OPENAI_API_KEY,
      model: "text-embedding-3-small",
    });

    await PineconeStore.fromDocuments(pageLevelDocs, embeddings, {
      pineconeIndex: pinecone.Index(PINECONE_INDEX_NAME),
      namespace: createdFile.id,
    });

    await db.file.update({
      data: { uploadStatus: "SUCCESS" },
      where: { id: createdFile.id },
    });
  } catch (err) {
    console.error("UPLOAD PROCESSING ERROR:", err);
    await db.file.update({
      data: { uploadStatus: "FAILED" },
      where: { id: createdFile.id },
    });
  }
};

export const ourFileRouter = {
  freePlanUploader: f({ pdf: { maxFileSize: "4MB" } }, { awaitServerData: false })
    .middleware(middleware)
    .onUploadComplete(onUploadComplete),
  proPlanUploader: f({ pdf: { maxFileSize: "16MB" } }, { awaitServerData: false })
    .middleware(middleware)
    .onUploadComplete(onUploadComplete),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;