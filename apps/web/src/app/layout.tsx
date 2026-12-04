import type { Metadata } from "next";
import { TRPCReactProvider } from "@/trpc/client.tsx";
import "./globals.css";

export const metadata: Metadata = {
  title: "Leadline",
  description: "A CRM for the whole customer life.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <TRPCReactProvider>{children}</TRPCReactProvider>
      </body>
    </html>
  );
}
