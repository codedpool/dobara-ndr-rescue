import { useEffect } from "react";
import { usePath } from "./lib/router";
import { ChatPage } from "./pages/Chat";
import { ConsoleApp } from "./pages/Console";
import { DemoPage } from "./pages/Demo";

export function App() {
  const path = usePath();
  const chat = /^\/c\/([A-Za-z0-9_.-]+)$/.exec(path);
  const isConsole = path === "/console" || path.startsWith("/console/");

  useEffect(() => {
    document.title = chat ? "Your delivery" : isConsole ? "Dobara: ops desk" : "Dobara: try the agent";
  }, [chat, isConsole]);

  if (chat) return <ChatPage token={chat[1]!} />;
  if (isConsole) return <ConsoleApp path={path} />;
  return <DemoPage />;
}
