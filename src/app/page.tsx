import { OrbitProvider } from "@/context/OrbitContext";
import { OrbitWorkspace } from "@/components/workspace/OrbitWorkspace";

export default function HomePage() {
  return (
    <OrbitProvider>
      <OrbitWorkspace />
    </OrbitProvider>
  );
}
