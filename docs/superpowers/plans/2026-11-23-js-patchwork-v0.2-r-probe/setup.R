# Reference probe: plots as patchwork's tests/testthat/helper-setup.R defines them (6b1d88c).
suppressMessages({
  library(ggplot2)
  library(patchwork)
  library(grid)
})
set_theme(theme_test() + theme(panel.grid = element_blank()))

p1 <- ggplot(mtcars) + geom_point(aes(mpg, disp)) + ggtitle('Plot 1')
p2 <- ggplot(mtcars) + geom_boxplot(aes(gear, disp, group = gear)) + ggtitle('Plot 2')
p3_bar <- ggplot(mtcars) + geom_point(aes(hp, wt, colour = mpg)) + ggtitle('Plot 3')
p3 <- p3_bar + guides(colour = "none")
p4 <- ggplot(mtcars) + geom_bar(aes(gear)) + facet_wrap(~cyl) + ggtitle('Plot 4')
p5l <- p1 + scale_y_continuous(labels = function(x) paste0("a long axis label signifying ", x))
p6 <- p1 + theme(axis.text = element_text(colour = "red")) + ggtitle("Interrupting plot")
p_guides <- p3_bar + scale_color_continuous(guide = guide_colorbar(
  theme = theme(legend.key.height = unit(1, "null"))
))
pw <- ((p1 / p2) | p3) / p4

draw <- function(p, png = NULL) {
  if (is.null(png)) png <- tempfile(fileext = ".png")
  ragg::agg_png(png, width = 960, height = 640, res = 96)
  print(p)
  grid.force()
  invisible(png)
}
