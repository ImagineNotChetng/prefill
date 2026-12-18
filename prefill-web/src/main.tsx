import { lazy, Suspense } from "react";
import { mount } from "./mount";
import { configureDocument, productFromPath } from "./product";

const products = {
  notes: lazy(() => import("./products/notes")),
  drive: lazy(() => import("./products/drive")),
  docs: lazy(() => import("./products/docs")),
  sheets: lazy(() => import("./products/sheets")),
  journal: lazy(() => import("./products/journal")),
  tasks: lazy(() => import("./products/tasks")),
};

const product = productFromPath(location.pathname);
configureDocument(product);
const Product = products[product];
const reporters = {
  notes: () => import("../../prefill-notes/apps/notes-web/src/report"),
  drive: () => import("../../prefill-notes/apps/notes-web/src/report"),
  docs: () => import("../../prefill-notes/apps/notes-web/src/report"),
  sheets: () => import("../../prefill-notes/apps/notes-web/src/report"),
  journal: () => import("../../prefill-journal/apps/journal-web/src/report"),
  tasks: () => import("../../prefill-tasks/apps/tasks-web/src/report"),
};
mount(<Suspense fallback={null}><Product /></Suspense>, (error) => {
  console.error(error);
  void reporters[product]().then(({ report }) => report("render", error));
});
