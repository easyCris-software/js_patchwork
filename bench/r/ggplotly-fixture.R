# Writes test/fixtures/ggplotly-p3-bar.json: R plotly's ggplotly() conversion of patchwork's test plot p3_bar
# (bench/r/common.R), the real-world input for js-patchwork's colour-bar tests (guides plan, Task 4).
# The fixture is committed; tests never run R. Regenerate with: Rscript bench/r/ggplotly-fixture.R
#
# ggplotly() is part of the R plotly package (MIT, plotly/plotly.R). Its output keeps the scientific scale on
# the tick labels of a separate, invisible helper trace whose colour scale is normalized to [0, 1], and writes
# the colour-bar title in the legacy string form (`title: "mpg"`, `titlefont`), which plotly.js 4 does not draw.
script <- sub("^--file=", "", grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)[1])
source(file.path(dirname(script), "common.R"))
suppressMessages(library(plotly))

pdf(NULL) # ggplotly measures text on the current device; never let R open Rplots.pdf
built <- plotly_build(ggplotly(p3_bar))$x
invisible(dev.off())
out <- file.path(dirname(script), "..", "..", "test", "fixtures", "ggplotly-p3-bar.json")
dir.create(dirname(out), showWarnings = FALSE, recursive = TRUE)
writeLines(plotly:::to_JSON(built[c("data", "layout")]), out)
cat("wrote", normalizePath(out), "with R plotly", as.character(packageVersion("plotly")), "\n")
