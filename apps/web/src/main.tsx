import "@fontsource-variable/fredoka";
import "@fontsource-variable/figtree";
import "./styles/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Landing } from "./Landing.tsx";
import { useRoute } from "./router.ts";
import { Join } from "./student/Join.tsx";
import { Work } from "./student/Work.tsx";
import { Editor } from "./teacher/Editor.tsx";
import { Home } from "./teacher/Home.tsx";
import { Report } from "./teacher/Report.tsx";
import { Share } from "./teacher/Share.tsx";

function App() {
  const route = useRoute();
  if (route.page === "landing") return <Landing />;
  if (route.page === "home") return <Home token={route.token} />;
  if (route.page === "share") return <Share key={route.id} token={route.token} id={route.id} />;
  if (route.page === "join") return <Join code={route.code} />;
  if (route.page === "report") return <Report key={route.id} token={route.token} id={route.id} />;
  if (route.page === "work") return <Work key={route.studentId} studentId={route.studentId} />;
  if (route.page === "edit") return <Editor key={route.id} token={route.token} id={route.id} />;
  return <Editor key="new" token={route.token} id={undefined} />;
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
