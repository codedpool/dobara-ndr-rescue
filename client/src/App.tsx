import { useEffect } from "react";
import { usePath } from "./lib/router";
import { ChatPage } from "./pages/Chat";
import { ConsoleApp } from "./pages/Console";
import { LandingPage } from "./pages/Landing";
import { TryPage } from "./pages/Try";

export function App() {
  const path = usePath();
  const chat = /^\/c\/([A-Za-z0-9_.-]+)$/.exec(path);
  const isConsole = path === "/console" || path.startsWith("/console/");
  const isTry = path === "/try";

  useEffect(() => {
    document.title = chat ? "Your delivery" : isConsole ? "Dobara: ops desk" : isTry ? "Dobara: try the chat" : "Dobara: failed deliveries, sent round again";
  }, [chat, isConsole, isTry]);

  if (chat) return <ChatPage token={chat[1]!} />;
  if (isConsole) return <ConsoleApp path={path} />;
  if (isTry) return <TryPage />;
  return <LandingPage />;
}
