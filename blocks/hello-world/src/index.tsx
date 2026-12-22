import "@notionhq/custom-blocks/nds.css"
import { NotionCustomBlock } from "@notionhq/custom-blocks/react"
import ReactDOM from "react-dom/client"
import { App } from "./App"
import "./index.css"

const root = document.getElementById("root")
if (!root) throw new Error("Missing root")
ReactDOM.createRoot(root).render(
  <NotionCustomBlock errorFallback={(e: Error) => <div role="alert">{e.message}</div>}>
    <App />
  </NotionCustomBlock>,
)
