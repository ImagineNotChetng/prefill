import { lazy, Suspense } from "react";
import { report } from "./report";
import { mount } from "../../../../prefill-web/src/mount";

const Product = lazy(() => import("./Product"));
mount(<Suspense fallback={null}><Product /></Suspense>, (error) => void report("render", error));
