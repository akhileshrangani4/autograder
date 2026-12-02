import "@fontsource-variable/fredoka";
import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "./Editor.tsx";
import { Home } from "./Home.tsx";
import { Join } from "./Join.tsx";
import { Landing } from "./Landing.tsx";
import { Report } from "./Report.tsx";
import { useRoute } from "./router.ts";
import { Share } from "./Share.tsx";
import { Work } from "./Work.tsx";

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
