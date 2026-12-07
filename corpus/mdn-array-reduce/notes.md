# Notes

Every code example lives in an open shadow root (`mdn-code-example`). A plain `outerHTML` capture loses all the code; this capture serialises open shadow roots as declarative `<template shadowrootmode="open">`, which the extension must also do (milestone 4). Includes definition lists, tables with inline code, and code nested in list items. The "Try it" example is a hidden copy of the interactive editor's code and is kept. Baseline banner, specifications, compatibility and "See also" are left out.
