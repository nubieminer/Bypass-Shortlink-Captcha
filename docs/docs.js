$('.menu').on('click', 'a', function(e){
    e.preventDefault();
    const target = $(this).attr('href');
    $('.content').children().removeClass('active');
    $(target).addClass('active');
    $('.menu').children().removeClass('active');
    $(this).addClass('active');
});
if (location.href.includes('#')) {
    const id = location.href.split('#')[1];
    $(`a[href='#${id}']`).click();
}
