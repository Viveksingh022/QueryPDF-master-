"use client";
import { trpc } from "@/app/_trpc/client";
import ChatInput from "./chatInput";
import Messages from "./messages";
import { Loader2 } from "lucide-react";
import ChatContextProvider from "./chatContext";

type ChatWrapperProps = {
  fileId: string;
};

function ChatWrapper({ fileId }: ChatWrapperProps) {
  const { data, isLoading } = trpc.getFileUploadStatus.useQuery(
    {
      fileId,
    },
    {
      refetchInterval: (data) =>
        data?.status === "SUCCESS" || data?.status === "FAILED" ? false : 500,
    }
  );

  if (isLoading)
    return (
      <div className="relative min-h-full bg-zinc-50 flex divide-y divide-zinc-200 flex-col justify-between gap-2">
        <div className="flex-1 flex flex-col justify-center items-centermb-28">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="h-8 w-8 text-blue-500 animate-spin " />
            <h3 className="font-semibold text-xl">Loading...</h3>
            <p className="text-zinc-500 text-sm">
              We&apos;re preparing your PDF{" "}
            </p>
          </div>
        </div>
        <ChatInput isDisabled />
      </div>
    );

    if (data?.status === "PROCESSING")
    return (
      <div className="relative min-h-full bg-zinc-50 flex divide-y divide-zinc-200 flex-col justify-between gap-2">
        <div className="flex-1 flex flex-col justify-center items-centermb-28">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="h-8 w-8 text-blue-500 animate-spin " />
            <h3 className="font-semibold text-xl">Processing PDF...</h3>
            <p className="text-zinc-500 text-sm">
              This won&apos;t take long.{" "}
            </p>
          </div>
        </div>
        <ChatInput isDisabled />
      </div>
    );
  return (
    <ChatContextProvider fileId={fileId}>
    <div className="relative min-h-full bg-zinc-50 divide-y flex divide-zinc-200 flex-col justify-between gap-2">
      <div className="flex flex-col flex-1 justify-between mb-28">
        {data?.status === "FAILED" && (
          <p className="p-3 text-center text-sm text-amber-700">
            PDF processing failed. You can still chat, but answers won&apos;t use the PDF.
          </p>
        )}
        <Messages fileId= {fileId}/>
      </div>
      <ChatInput />
    </div>
   </ChatContextProvider>
  );
}

export default ChatWrapper;
