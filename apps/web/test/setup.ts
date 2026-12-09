import { configure } from "@testing-library/react";

// findBy* and waitFor give up after 1 s by default. On main CI runs every package's tests at once,
// and a Bulletin test once missed that window under load; 5 s keeps the tests the same, only
// patient.
configure({ asyncUtilTimeout: 5000 });
