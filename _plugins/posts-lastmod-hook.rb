# Adapted from Chirpy Starter. Pass filenames directly to Git.
require 'open3'

Jekyll::Hooks.register [:posts, :guides], :post_init do |post|
  dates, status = Open3.capture2('git', 'log', '-2', '--format=%aI', '--', post.path)
  next unless status.success? && dates.lines.length == 2

  post.data['last_modified_at'] = dates.lines.first.chomp
end
