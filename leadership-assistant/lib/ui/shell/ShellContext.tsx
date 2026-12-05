"use client";

import { createContext, useContext } from "react";

/** Whether the sidebar drawer is open on small screens. */
export const ShellContext = createContext<{ open: boolean; setOpen: (v: boolean) => void }>({ open: false, setOpen: () => {} });
export const useShell = () => useContext(ShellContext);
