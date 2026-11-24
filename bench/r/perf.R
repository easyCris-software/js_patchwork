# Times R patchwork from prepared data to an SVG string in memory (plan Task 22).
# Usage: Rscript bench/r/perf.R <out-dir> [repetitions]   writes <out-dir>/r-perf.json
script <- sub("^--file=", "", grep("^--file=", commandArgs(trailingOnly = FALSE), value = TRUE)[1])
source(file.path(dirname(script), "common.R"))
args <- commandArgs(trailingOnly = TRUE)
out <- args[1]
reps <- if (length(args) > 1) as.integer(args[2]) else 5L
dir.create(out, showWarnings = FALSE, recursive = TRUE)

# Prepared data, outside every timer. The dense set matches bench/data.ts points().
n <- 100000
dense <- lapply(0:8, function(panel) { x <- 0:(n - 1); data.frame(x = x, y = sin(x / 1000) + (x %% 7) / 10 + panel) })

builders <- list(
  `mtcars-3` = function() {
    a <- ggplot(mtcars) + geom_point(aes(mpg, disp)) + ggtitle('Plot 1')
    b <- ggplot(mtcars) + geom_boxplot(aes(gear, disp, group = gear)) + ggtitle('Plot 2')
    c <- ggplot(mtcars) + geom_point(aes(hp, wt, colour = mpg)) + ggtitle('Plot 3') + guides(colour = "none")
    a + b + c
  },
  `dense-9` = function() wrap_plots(lapply(dense, function(d) ggplot(d) + geom_point(aes(x, y), size = 0.3)))
)

ms <- function(t0) as.numeric(difftime(Sys.time(), t0, units = "secs")) * 1000
# From prepared data to a complete SVG string: build the plots and composition, print to a fresh svgstring device.
to_svg <- function(build) {
  dev <- svglite::svgstring(width = 960 / 96, height = 640 / 96)
  print(build())
  invisible(dev.off())
  dev()
}
heap_high_water_mib <- function() {
  usage <- gc()
  mb <- match("max used", colnames(usage)) + 1L
  stopifnot(identical(colnames(usage)[[mb]], "(Mb)"))
  sum(usage[, mb])
}

rows <- list()
for (dataset in names(builders)) {
  build <- builders[[dataset]]
  invisible(to_svg(build)) # warm once
  timings <- numeric(); grobs <- numeric(); heaps <- numeric(); kind <- NULL
  for (i in seq_len(reps)) {
    invisible(gc(reset = TRUE))
    t0 <- Sys.time()
    svg <- to_svg(build)
    timings[i] <- ms(t0)
    heaps[i] <- heap_high_water_mib()
    # Validate outside the timer: 960 x 640 px is 720 x 480 pt; graphic content present.
    stopifnot(nchar(svg) > 1000, grepl("viewBox='0 0 720.00 480.00'", svg, fixed = TRUE), grepl("<circle", svg, fixed = TRUE))
    kind <- if (grepl("<image", svg, fixed = TRUE)) "mixed" else "vector"
    pdf(NULL) # patchworkGrob measures text on the current device; never let R open Rplots.pdf
    t1 <- Sys.time()
    invisible(patchworkGrob(build()))
    grobs[i] <- ms(t1)
    invisible(dev.off())
    rm(svg)
  }
  rows[[length(rows) + 1]] <- list(
    dataset = dataset, inputToSvgMs = median(timings), trialsMs = unname(timings), outputKind = kind,
    diagnostics = list(patchworkGrobMs = median(grobs), rHeapHighWaterMiB = median(heaps))
  )
  cat(sprintf("%-9s inputToSvgMs %.1f  patchworkGrobMs %.1f  rHeapHighWaterMiB %.1f  (%s)\n", dataset, median(timings), median(grobs), median(heaps), paste(round(timings), collapse = " ")))
}
versions <- list(
  R = R.version.string, ggplot2 = as.character(packageVersion("ggplot2")), patchwork = as.character(packageVersion("patchwork")),
  svglite = as.character(packageVersion("svglite")),
  renderer = "svglite::svgstring at 10 x 6.667 in (960 x 640 px at 96 dpi); every mark is vector"
)
jsonlite::write_json(list(engine = "r", versions = versions, rows = rows), file.path(out, "r-perf.json"), auto_unbox = TRUE, digits = NA, pretty = TRUE)
