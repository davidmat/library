import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { api } from "../config";
import { Register } from "../Register";

export const Route = createFileRoute("/register")({
  component: function RegisterPage() {
    const navigate = useNavigate();
    return (
      <Register
        api={api}
        hash={window.location.hash}
        onDone={() => void navigate({ to: "/", hash: "" })}
      />
    );
  },
});
