# The plots of patchwork's tests (tests/testthat at 6b1d88c: helper-setup.R, test-collect.R, test-layout.R),
# drawn under theme_test() with panel.grid blank. Sourced by parity.R and perf.R.
# Run directly to write mtcars as JSON columns: Rscript bench/r/common.R <out-dir>
suppressMessages({
  library(ggplot2)
  library(patchwork)
  library(grid)
})
set_theme(theme_test() + theme(panel.grid = element_blank()))

p1 <- ggplot(mtcars) + geom_point(aes(mpg, disp)) + ggtitle('Plot 1')
p2 <- ggplot(mtcars) + geom_boxplot(aes(gear, disp, group = gear)) + ggtitle('Plot 2')
# patchwork's p3 draws a colour bar. Only the guide-collection cases keep it (spec §11).
p3_bar <- ggplot(mtcars) + geom_point(aes(hp, wt, colour = mpg)) + ggtitle('Plot 3')
p3 <- p3_bar + guides(colour = "none")
p4 <- ggplot(mtcars) + geom_bar(aes(gear)) + facet_wrap(~cyl) + ggtitle('Plot 4')
p5l <- p1 + scale_y_continuous(labels = function(x) paste0("a long axis label signifying ", x))
p6 <- p1 + theme(axis.text = element_text(colour = "red")) + ggtitle("Interrupting plot")
p_guides <- p3_bar + scale_color_continuous(guide = guide_colorbar(
  theme = theme(legend.key.height = unit(1, "null"))
))
p_f <- ggplot(mtcars) + geom_point(aes(hp, disp)) + coord_fixed() + ggtitle('Fixed Aspect')
p_l1 <- ggplot(mtcars, aes(cyl, qsec, color = as.factor(vs))) + geom_point()
p_l2 <- p_l1 + labs(color = "a very looooooong legend title")
p5 <- ggplot(mtcars) +
  geom_bar(aes(y = factor(gear), fill = factor(gear))) +
  scale_y_discrete(
    "",
    labels = c("3 gears are often enough",
               "But, you know, 4 is a nice number",
               "I would def go with 5 gears in a modern car")
  )
test_composition <- function(third_plot) ((p1 / p2) | third_plot) / p4
pw <- test_composition(p3)

#' Draws a plot at 960 x 640 px and 96 dpi with ragg, and forces the grob tree.
draw <- function(p, png = tempfile(fileext = ".png")) {
  ragg::agg_png(png, width = 960, height = 640, res = 96)
  print(p)
  grid.force()
  invisible(png)
}

write_mtcars <- function(path) {
  jsonlite::write_json(as.list(mtcars[c("mpg", "cyl", "disp", "hp", "wt", "gear", "qsec", "vs")]), path, digits = NA)
}

if (sys.nframe() == 0L) {
  out <- commandArgs(trailingOnly = TRUE)[1]
  dir.create(out, showWarnings = FALSE, recursive = TRUE)
  write_mtcars(file.path(out, "mtcars.json"))
}
